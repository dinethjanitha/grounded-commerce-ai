import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid5

from qdrant_client import AsyncQdrantClient, models

from .embeddings import EmbeddingMetadata


VECTOR_NAMESPACE = UUID("4e4c6613-c96c-4d68-9f4d-921874836356")


def decoded_json(value: Any, fallback: Any) -> Any:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            return fallback
    return value


@dataclass(frozen=True)
class IndexChunk:
    chunk_id: str
    chunk_type: str
    text: str
    metadata: dict[str, Any]

    @property
    def checksum(self) -> str:
        return hashlib.sha256(self.text.encode()).hexdigest()


def deterministic_point_id(tenant_id: str, revision_id: str, chunk_id: str) -> str:
    return str(uuid5(VECTOR_NAMESPACE, f"{tenant_id}:{revision_id}:{chunk_id}"))


def build_index_chunks(revision: dict[str, Any], document_chunks: list[dict[str, Any]] | None = None) -> list[IndexChunk]:
    kind = str(revision["kind"])
    structured = revision.get("structured_data") or {}
    if kind in ("article", "policy") and document_chunks:
        return [IndexChunk(str(row["deterministic_chunk_id"]), str(row["chunk_type"]),
            str(row.get("effective_content") or row["content"]), {
                "page_number": row.get("page_number"), "block_index": row.get("block_index"),
                "heading": row.get("heading_title"), "parent_heading": row.get("parent_heading"),
                "hierarchy_path": decoded_json(row.get("hierarchy_path"), []) or [],
                "source_location": decoded_json(row.get("source_location"), {}) or {},
            }) for row in document_chunks]
    source = structured.get("source")
    source_identity = source.get("source_identity") if isinstance(source, dict) else None
    identity = str(structured.get("sku") or source_identity or revision["id"])
    metadata = {key: structured.get(key) for key in (
        "name", "sku", "product_code", "code", "brand", "category", "availability", "stock_quantity",
        "price", "sale_price", "currency", "description", "image_url", "product_url", "question", "answer",
        "tags", "source")
        if structured.get(key) is not None}
    return [IndexChunk(identity, kind, str(revision["content"]), metadata)]


def configuration_checksum(metadata: EmbeddingMetadata) -> str:
    return metadata.configuration_checksum


def content_set_checksum(chunks: list[IndexChunk]) -> str:
    encoded = json.dumps([(chunk.chunk_id, chunk.checksum) for chunk in chunks], separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(encoded.encode()).hexdigest()


def point_payload(revision: dict[str, Any], chunk: IndexChunk, embedding: EmbeddingMetadata,
                  generation: int, indexed_at: str | None = None) -> dict[str, Any]:
    payload = {
        "tenant_id": str(revision["tenant_id"]), "knowledge_item_id": str(revision["knowledge_item_id"]),
        "revision_id": str(revision["id"]), "document_id": str(revision["source_document_id"]) if revision.get("source_document_id") else None,
        "chunk_id": chunk.chunk_id, "chunk_type": chunk.chunk_type, "source_type": revision["source_type"],
        "content": chunk.text, "content_checksum": chunk.checksum, "knowledge_kind": revision["kind"],
        "title": revision.get("title") or "Untitled", "language": revision.get("language", "en"),
        "embedding_provider": embedding.provider, "embedding_model": embedding.model,
        "embedding_dimension": embedding.dimension, "index_generation": generation,
        "indexed_at": indexed_at or datetime.now(timezone.utc).isoformat(), **chunk.metadata,
    }
    return {key: value for key, value in payload.items() if value is not None}


def tenant_filter(tenant_id: str, *conditions: models.FieldCondition) -> models.Filter:
    return models.Filter(must=[models.FieldCondition(key="tenant_id", match=models.MatchValue(value=tenant_id)), *conditions])


class TenantQdrantIndex:
    payload_indexes = ("tenant_id", "knowledge_item_id", "revision_id", "chunk_id", "index_generation")

    def __init__(self, client: AsyncQdrantClient):
        self.client = client

    async def ensure_collection(self, name: str, dimension: int, distance: str) -> None:
        collections = await self.client.get_collections()
        if not any(item.name == name for item in collections.collections):
            await self.client.create_collection(name, vectors_config=models.VectorParams(
                size=dimension, distance=models.Distance(distance)))
        info = await self.client.get_collection(name)
        vector_config = info.config.params.vectors
        if not isinstance(vector_config, models.VectorParams) or vector_config.size != dimension or vector_config.distance.value.lower() != distance.lower():
            raise RuntimeError("The Qdrant collection configuration is incompatible with the embedding generation.")
        for field in self.payload_indexes:
            schema = models.PayloadSchemaType.INTEGER if field == "index_generation" else models.PayloadSchemaType.KEYWORD
            if field not in info.payload_schema:
                await self.client.create_payload_index(name, field_name=field, field_schema=schema, wait=True)

    async def upsert(self, name: str, tenant_id: str, points: list[models.PointStruct]) -> None:
        if any(str(point.payload.get("tenant_id")) != tenant_id for point in points):
            raise ValueError("Point tenant does not match the authenticated job tenant.")
        await self.client.upsert(name, points=points, wait=True)

    async def count(self, name: str, tenant_id: str, **matches: str | int) -> int:
        conditions = [models.FieldCondition(key=key, match=models.MatchValue(value=value)) for key, value in matches.items()]
        result = await self.client.count(name, count_filter=tenant_filter(tenant_id, *conditions), exact=True)
        return result.count

    async def delete(self, name: str, tenant_id: str, **matches: str | int) -> None:
        conditions = [models.FieldCondition(key=key, match=models.MatchValue(value=value)) for key, value in matches.items()]
        await self.client.delete(name, points_selector=tenant_filter(tenant_id, *conditions), wait=True)

    async def scroll(self, name: str, tenant_id: str, limit: int = 20):
        return await self.client.scroll(name, scroll_filter=tenant_filter(tenant_id), limit=limit, with_payload=True)

    async def search(self, name: str, tenant_id: str, vector: list[float], limit: int,
                     conditions: list[models.FieldCondition] | None = None, score_threshold: float | None = None):
        result = await self.client.query_points(
            collection_name=name,
            query=vector,
            query_filter=tenant_filter(tenant_id, *(conditions or [])),
            limit=limit,
            with_payload=True,
            with_vectors=False,
            score_threshold=score_threshold,
        )
        return result.points
