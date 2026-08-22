import asyncio
import json
import time
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import asyncpg
from qdrant_client import AsyncQdrantClient, models

from .config import Settings, get_settings
from .embeddings import EmbeddingError, EmbeddingProvider, create_embedding_provider, validate_embeddings
from .models import RetrievalSearchRequest
from .observability import logger
from .reranking import RerankError, RerankProvider, create_rerank_provider, rerank_candidates
from .vector_index import TenantQdrantIndex


class RetrievalError(RuntimeError):
    def __init__(self, code: str, message: str, status_code: int = 503):
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass
class Candidate:
    identity: tuple[str, str]
    payload: dict[str, Any]
    semantic_score: float | None = None
    semantic_rank: int | None = None
    lexical_score: float | None = None
    lexical_rank: int | None = None
    exact_match: bool = False
    combined_score: float = 0.0
    original_hybrid_rank: int | None = None
    rerank_rank: int | None = None
    rerank_score: float | None = None
    selection_reason: str | None = None


class HybridRetriever:
    def __init__(self, settings: Settings | None = None, provider: EmbeddingProvider | None = None,
                 qdrant_client: AsyncQdrantClient | None = None, rerank_provider: RerankProvider | None = None):
        self.settings = settings or get_settings()
        self.provider = provider or create_embedding_provider(self.settings)
        self.client = qdrant_client or AsyncQdrantClient(
            url=self.settings.qdrant_url,
            api_key=self.settings.qdrant_api_key.get_secret_value(),
            timeout=self.settings.qdrant_timeout_seconds,
        )
        self.index = TenantQdrantIndex(self.client)
        self.rerank_provider = rerank_provider

    async def close(self):
        await self.client.close()

    async def search(self, tenant_id: UUID, request: RetrievalSearchRequest, request_id: str | None = None) -> dict[str, Any]:
        query = " ".join(request.query.split())
        if not query:
            raise RetrievalError("QUERY_INVALID", "A non-empty search query is required.", 422)
        try:
            async with asyncio.timeout(self.settings.retrieval_timeout_seconds):
                started = time.perf_counter()
                response = await self._search(str(tenant_id), query, request)
                scores = [row.get("rerank_score") for row in response["results"] if row.get("rerank_score") is not None]
                logger.info("retrieval_completed", extra={"request_id": request_id, "tenant_id": str(tenant_id),
                    "strategy": request.strategy, "candidate_count": response.get("candidate_count", response["count"]),
                    "selected_count": response["count"], "rerank_provider": response.get("rerank_provider"),
                    "rerank_model": response.get("rerank_model"), "rerank_duration_ms": response.get("rerank_duration_ms"),
                    "rerank_attempt_count": response.get("rerank_attempt_count", 0),
                    "total_retrieval_duration_ms": round((time.perf_counter() - started) * 1000, 2),
                    "exact_match_preserved": any(row["exact_match"] for row in response["results"]),
                    "rerank_status": response.get("rerank_status"), "fallback_reason": response.get("fallback_reason"),
                    "rerank_score_min": min(scores) if scores else None, "rerank_score_max": max(scores) if scores else None})
                response.pop("candidate_count", None)
                response.pop("rerank_attempt_count", None)
                return response
        except TimeoutError as error:
            raise RetrievalError("RETRIEVAL_TIMEOUT", "Retrieval timed out.") from error
        except EmbeddingError:
            raise

    async def _search(self, tenant_id: str, query: str, request: RetrievalSearchRequest) -> dict[str, Any]:
        connection = await asyncpg.connect(self.settings.database_url)
        try:
            transaction = connection.transaction()
            await transaction.start()
            await connection.execute("SELECT set_config('app.current_tenant_id',$1,true)", tenant_id)
            generation = await connection.fetchrow("""SELECT id,generation,provider,model,dimension,distance_metric,
              physical_collection_name,configuration_checksum FROM embedding_index_generations
              WHERE logical_name='tenant_knowledge' AND status='active'""")
            if not generation:
                await transaction.rollback()
                raise RetrievalError("ACTIVE_GENERATION_MISSING", "The retrieval index is not available.")
            metadata = self.provider.metadata()
            if (generation["provider"] != metadata.provider or generation["model"] != metadata.model
                    or generation["dimension"] != metadata.dimension
                    or generation["configuration_checksum"] != metadata.configuration_checksum):
                await transaction.rollback()
                raise RetrievalError("ACTIVE_GENERATION_CONFIGURATION_MISMATCH", "The retrieval index is not available.")
            candidate_limit = min(self.settings.retrieval_max_candidates,
                                  self.settings.rerank_candidate_limit if request.strategy == "reranked"
                                  else request.limit * self.settings.retrieval_candidate_multiplier)
            lexical = await self._lexical(connection, tenant_id, generation["id"], query, request, candidate_limit)
            await transaction.commit()

            semantic = []
            embedding_fallback_reason = None
            try:
                vector = validate_embeddings([await self.provider.embed_query(query)], 1, generation["dimension"])[0]
                semantic = await self._semantic(tenant_id, generation, vector, request, candidate_limit)
                eligible = await self._eligible(connection, tenant_id, generation["id"], semantic)
                semantic = [row for row in semantic if row.identity[0] in eligible]
                for row in semantic:
                    row.payload.update(self._canonical_structured_fields(eligible[row.identity[0]]))
            except EmbeddingError as error:
                if not self._can_use_lexical_fallback(error):
                    raise
                embedding_fallback_reason = error.code
            hybrid_limit = self.settings.rerank_candidate_limit if request.strategy == "reranked" else request.limit
            results = self._fuse(semantic, lexical, hybrid_limit)
            rerank = {"status": "disabled", "provider": None, "model": None, "duration_ms": None, "reason": None, "attempts": 0}
            if request.strategy == "reranked" and results:
                started = time.perf_counter()
                provider = self.rerank_provider
                try:
                    provider = provider or create_rerank_provider(self.settings)
                    results, rerank = await rerank_candidates(query, results, self.settings, provider, request.limit)
                except RerankError as error:
                    results = results[:min(request.limit, self.settings.rerank_top_k)]
                    rerank = {"status": "fallback", "provider": self.settings.rerank_provider,
                        "model": self.settings.rerank_model, "duration_ms": round((time.perf_counter() - started) * 1000, 2),
                        "reason": error.code, "attempts": getattr(provider, "last_attempts", 0)}
                    for row in results: row.selection_reason = "hybrid_fallback"
            return {
                "generation": {key: generation[key] for key in
                    ("generation", "provider", "model", "dimension", "distance_metric")},
                "results": [self._response(row, rank) for rank, row in enumerate(results, 1)],
                "count": len(results),
                "rerank_status": rerank["status"], "rerank_provider": rerank["provider"],
                "rerank_model": rerank["model"], "rerank_duration_ms": rerank["duration_ms"],
                "fallback_reason": rerank["reason"] or embedding_fallback_reason,
                "rerank_attempt_count": rerank.get("attempts", 0),
                "candidate_count": len(semantic) + len(lexical),
            }
        finally:
            await connection.close()

    @staticmethod
    def _can_use_lexical_fallback(error: EmbeddingError) -> bool:
        return error.retryable and error.code in {"EMBEDDING_NETWORK_ERROR", "EMBEDDING_PROVIDER_UNAVAILABLE"}

    async def _semantic(self, tenant_id, generation, vector, request, limit):
        filters = request.filters
        conditions = [models.FieldCondition(key="index_generation", match=models.MatchValue(value=generation["generation"]))]
        for key, value in (("knowledge_kind", filters.knowledge_kind), ("category", filters.category), ("brand", filters.brand),
                           ("source", filters.source), ("language", filters.language),
                           ("availability", filters.availability)):
            if value is not None:
                conditions.append(models.FieldCondition(key=key, match=models.MatchValue(value=value)))
        points = await self.index.search(generation["physical_collection_name"], tenant_id, vector, limit, conditions,
                                         self.settings.retrieval_semantic_min_score)
        return [Candidate((str(point.payload.get("revision_id")), str(point.payload.get("chunk_id"))),
                          dict(point.payload), semantic_score=float(point.score), semantic_rank=rank)
                for rank, point in enumerate(points, 1) if point.payload]

    async def _lexical(self, connection, tenant_id, generation_id, query, request, limit):
        filters = request.filters
        rows = await connection.fetch("""WITH ranked AS (
          SELECT l.*, ts_rank_cd(l.search_vector, plainto_tsquery('simple',$3), 32) AS text_score,
            CASE WHEN $10 AND (lower(coalesce(l.sku,''))=lower($3) OR
              lower(coalesce(l.product_code,''))=lower($3)) THEN TRUE ELSE FALSE END AS exact_match
          FROM knowledge_lexical_chunks l
          JOIN knowledge_items i ON i.tenant_id=l.tenant_id AND i.id=l.knowledge_item_id
          JOIN knowledge_item_versions v ON v.tenant_id=l.tenant_id AND v.id=l.version_id
          JOIN knowledge_indexed_revisions r ON r.tenant_id=l.tenant_id AND r.version_id=l.version_id
            AND r.generation_id=l.generation_id AND r.deactivated_at IS NULL
          WHERE l.tenant_id=$1 AND l.generation_id=$2 AND i.status='published'
            AND i.published_version=v.version
            AND ($4::text IS NULL OR i.kind=$4) AND ($5::text IS NULL OR l.category=$5)
            AND ($6::text IS NULL OR l.source=$6) AND ($7::text IS NULL OR l.language=$7)
            AND ($8::text IS NULL OR l.availability=$8)
            AND ($11::text IS NULL OR lower(coalesce(l.metadata->>'brand',''))=lower($11))
            AND (l.search_vector @@ plainto_tsquery('simple',$3) OR ($10 AND
              (lower(coalesce(l.sku,''))=lower($3) OR lower(coalesce(l.product_code,''))=lower($3)
               OR lower(coalesce(l.product_name,''))=lower($3))))
        ) SELECT ranked.*,v.structured_data AS revision_structured_data FROM ranked
          JOIN knowledge_item_versions v ON v.tenant_id=ranked.tenant_id AND v.id=ranked.version_id
          ORDER BY exact_match DESC, text_score DESC, version_id, chunk_id LIMIT $9""",
          UUID(tenant_id), generation_id, query, filters.knowledge_kind, filters.category, filters.source,
          filters.language, filters.availability, limit, request.exact_match, filters.brand)
        candidates = []
        for rank, row in enumerate(rows, 1):
            raw_metadata = row["metadata"] or {}
            payload = json.loads(raw_metadata) if isinstance(raw_metadata, str) else dict(raw_metadata)
            payload.update({key: row[key] for key in ("knowledge_item_id", "version_id", "chunk_id", "chunk_type",
                "title", "content", "sku", "product_code", "product_name", "category", "availability")})
            payload.update(self._canonical_structured_fields(row["revision_structured_data"]))
            if row["source"] is not None:
                payload["source"] = row["source"]
            payload["revision_id"] = payload.pop("version_id")
            candidates.append(Candidate((str(row["version_id"]), row["chunk_id"]), payload,
                lexical_score=float(row["text_score"]), lexical_rank=rank, exact_match=row["exact_match"]))
        return candidates

    async def _eligible(self, connection, tenant_id, generation_id, semantic):
        revision_ids = list({UUID(row.identity[0]) for row in semantic})
        if not revision_ids:
            return set()
        transaction = connection.transaction()
        await transaction.start()
        try:
            await connection.execute("SELECT set_config('app.current_tenant_id',$1,true)", tenant_id)
            rows = await connection.fetch("""SELECT v.id,v.structured_data FROM knowledge_item_versions v
              JOIN knowledge_items i ON i.tenant_id=v.tenant_id AND i.id=v.knowledge_item_id
              JOIN knowledge_indexed_revisions r ON r.tenant_id=v.tenant_id AND r.version_id=v.id
              WHERE v.id=ANY($1::uuid[]) AND r.generation_id=$2 AND r.deactivated_at IS NULL
                AND i.status='published' AND i.published_version=v.version""", revision_ids, generation_id)
            await transaction.commit()
            return {str(row["id"]): row["structured_data"] for row in rows}
        except Exception:
            await transaction.rollback()
            raise

    def _fuse(self, semantic, lexical, limit):
        merged: dict[tuple[str, str], Candidate] = {}
        for candidate in [*semantic, *lexical]:
            current = merged.get(candidate.identity)
            if not current:
                current = Candidate(candidate.identity, candidate.payload)
                merged[candidate.identity] = current
            if candidate.semantic_rank:
                current.semantic_rank, current.semantic_score = candidate.semantic_rank, candidate.semantic_score
            if candidate.lexical_rank:
                current.lexical_rank, current.lexical_score = candidate.lexical_rank, candidate.lexical_score
                current.exact_match = candidate.exact_match
                current.payload = {**current.payload, **candidate.payload}
        for candidate in merged.values():
            candidate.combined_score = ((1 / (60 + candidate.semantic_rank)) if candidate.semantic_rank else 0) + \
                ((1 / (60 + candidate.lexical_rank)) if candidate.lexical_rank else 0) + \
                (1.0 if candidate.exact_match else 0)
        ordered = sorted(merged.values(), key=lambda row: (-row.combined_score, row.identity))
        for rank, row in enumerate(ordered, 1): row.original_hybrid_rank = rank
        selected, per_item = [], {}
        for row in ordered:
            item_id = str(row.payload.get("knowledge_item_id"))
            if per_item.get(item_id, 0) >= self.settings.retrieval_max_chunks_per_item:
                continue
            selected.append(row)
            per_item[item_id] = per_item.get(item_id, 0) + 1
            if len(selected) == limit:
                break
        return selected

    @staticmethod
    def _canonical_structured_fields(raw: Any) -> dict[str, Any]:
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except json.JSONDecodeError:
                return {}
        if not isinstance(raw, dict):
            return {}
        fields = ("name", "sku", "product_code", "code", "brand", "category", "availability",
            "stock_quantity", "price", "sale_price", "currency", "description", "image_url", "product_url",
            "question", "answer")
        return {key: raw[key] for key in fields if raw.get(key) is not None}

    @staticmethod
    def _source_fields(payload: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
        raw_source = payload.get("source")
        raw_location = payload.get("source_location")
        if isinstance(raw_location, str):
            try:
                raw_location = json.loads(raw_location)
            except json.JSONDecodeError:
                raw_location = None
        source_location = dict(raw_location) if isinstance(raw_location, dict) else {}
        source = None
        if isinstance(raw_source, str):
            source = raw_source.strip()[:500] or None
        elif isinstance(raw_source, dict):
            source_location = {**{str(key): value for key, value in raw_source.items()}, **source_location}
            for key in ("label", "filename", "url", "name"):
                value = raw_source.get(key)
                if isinstance(value, str) and value.strip():
                    source = value.strip()[:500]
                    break
        return source, source_location

    @staticmethod
    def _hierarchy(payload: dict[str, Any]) -> list[str]:
        raw = payload.get("hierarchy_path")
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except json.JSONDecodeError:
                return []
        if not isinstance(raw, (list, tuple)):
            return []
        return [item.strip() for item in raw if isinstance(item, str) and item.strip()]

    def _response(self, candidate, rank):
        p = candidate.payload
        source, source_location = self._source_fields(p)
        return {
            "knowledge_item_id": p["knowledge_item_id"], "revision_id": p["revision_id"],
            "document_id": p.get("document_id"), "chunk_id": str(p["chunk_id"]),
            "chunk_type": p["chunk_type"], "content": p["content"], "title": p.get("title", "Untitled"),
            "source": source, "page": p.get("page_number"), "heading": p.get("heading"),
            "hierarchy": self._hierarchy(p), "source_location": source_location,
            "product": {key: p[key] for key in ("sku", "product_code", "name", "product_name", "brand",
                "category", "availability", "stock_quantity", "price", "sale_price", "currency", "description",
                "image_url", "product_url") if p.get(key) is not None},
            "faq": {key: p[key] for key in ("question", "answer", "category") if p.get(key) is not None},
            "semantic_score": candidate.semantic_score, "semantic_rank": candidate.semantic_rank,
            "lexical_score": candidate.lexical_score, "lexical_rank": candidate.lexical_rank,
            "combined_score": candidate.combined_score, "combined_rank": rank, "exact_match": candidate.exact_match,
            "original_hybrid_rank": candidate.original_hybrid_rank, "rerank_rank": candidate.rerank_rank,
            "rerank_score": candidate.rerank_score, "final_context_rank": rank,
            "selection_reason": candidate.selection_reason,
        }
