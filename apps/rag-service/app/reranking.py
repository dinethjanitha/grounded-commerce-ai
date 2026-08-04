import asyncio
import hashlib
import math
import time
from dataclasses import dataclass
from typing import Any

import httpx


_semaphores: dict[tuple[str, str, int], asyncio.Semaphore] = {}


def _provider_semaphore(settings) -> asyncio.Semaphore:
    key = (str(getattr(settings, "rerank_provider", "deterministic")),
           str(getattr(settings, "rerank_model", "default")), int(getattr(settings, "rerank_concurrency", 2)))
    if key not in _semaphores:
        _semaphores[key] = asyncio.Semaphore(key[2])
    return _semaphores[key]


class RerankError(RuntimeError):
    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.code, self.retryable = code, retryable


@dataclass(frozen=True)
class RerankResult:
    candidate_index: int
    score: float
    rank: int


@dataclass(frozen=True)
class RerankMetadata:
    provider: str
    model: str
    configuration_version: str
    candidate_limit: int
    score_semantics: str


class RerankProvider:
    async def rerank(self, query: str, documents: list[str], top_k: int) -> list[RerankResult]:
        raise NotImplementedError

    def metadata(self) -> RerankMetadata:
        raise NotImplementedError


def validate_rerank_results(payload: Any, document_count: int, top_k: int) -> list[RerankResult]:
    if not isinstance(payload, list) or len(payload) != min(top_k, document_count):
        raise RerankError("RERANK_RESPONSE_INVALID", "The reranker returned an invalid result set.")
    results: list[RerankResult] = []
    seen: set[int] = set()
    for rank, row in enumerate(payload, 1):
        if not isinstance(row, dict) or isinstance(row.get("index"), bool) or not isinstance(row.get("index"), int):
            raise RerankError("RERANK_RESPONSE_INVALID", "The reranker returned an invalid result set.")
        index, score = row["index"], row.get("relevance_score", row.get("score"))
        if index < 0 or index >= document_count or index in seen or not isinstance(score, (int, float)) or not math.isfinite(score):
            raise RerankError("RERANK_RESPONSE_INVALID", "The reranker returned an invalid result set.")
        seen.add(index)
        results.append(RerankResult(index, float(score), rank))
    return results


class DeterministicRerankProvider(RerankProvider):
    def __init__(self, candidate_limit: int = 20, model: str = "deterministic-rerank-v1"):
        self._metadata = RerankMetadata("deterministic", model, "1", candidate_limit, "stable lexical overlap score")

    def metadata(self) -> RerankMetadata:
        return self._metadata

    async def rerank(self, query: str, documents: list[str], top_k: int) -> list[RerankResult]:
        query_terms = set(query.lower().split())
        scored = []
        for index, document in enumerate(documents):
            terms = set(document.lower().split())
            overlap = len(query_terms & terms) / max(1, len(query_terms))
            tie = int(hashlib.sha256(document.encode()).hexdigest()[:8], 16) / 2**32 / 1_000_000
            scored.append((-(overlap + tie), index, overlap))
        scored.sort()
        return [RerankResult(index, score, rank) for rank, (_, index, score) in enumerate(scored[:top_k], 1)]


class VoyageRerankProvider(RerankProvider):
    endpoint = "https://api.voyageai.com/v1/rerank"

    def __init__(self, api_key: str, model: str, candidate_limit: int, timeout_seconds: float, max_attempts: int,
                 client: httpx.AsyncClient | None = None):
        if not api_key:
            raise RerankError("RERANK_AUTHENTICATION_MISSING", "Reranker credentials are not configured.")
        self._api_key, self._client = api_key, client
        self._timeout, self._attempts = timeout_seconds, max_attempts
        self.last_attempts = 0
        self._metadata = RerankMetadata("voyage", model, "voyage-rerank-v1", candidate_limit, "Voyage relevance_score (higher is more relevant)")

    def metadata(self) -> RerankMetadata:
        return self._metadata

    async def rerank(self, query: str, documents: list[str], top_k: int) -> list[RerankResult]:
        if not documents or len(documents) > self._metadata.candidate_limit:
            raise RerankError("RERANK_INPUT_INVALID", "The reranker input is invalid.")
        own = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        try:
            for attempt in range(1, self._attempts + 1):
                self.last_attempts = attempt
                try:
                    response = await client.post(self.endpoint, headers={"Authorization": f"Bearer {self._api_key}"},
                        json={"query": query, "documents": documents, "model": self._metadata.model, "top_k": top_k, "return_documents": False, "truncation": False})
                except (httpx.TimeoutException, httpx.NetworkError) as error:
                    if attempt == self._attempts: raise RerankError("RERANK_NETWORK_ERROR", "The reranker is unavailable.", True) from error
                    await asyncio.sleep(min(8, 2 ** (attempt - 1))); continue
                if response.status_code in (401, 403): raise RerankError("RERANK_AUTHENTICATION_FAILED", "Reranker authentication failed.")
                if response.status_code in (429,) or response.status_code >= 500:
                    if attempt == self._attempts: raise RerankError("RERANK_PROVIDER_UNAVAILABLE", "The reranker is temporarily unavailable.", True)
                    retry_after = response.headers.get("retry-after")
                    try: delay = min(30, float(retry_after)) if retry_after else 2 ** (attempt - 1)
                    except ValueError: delay = 2 ** (attempt - 1)
                    await asyncio.sleep(delay); continue
                if response.status_code >= 400: raise RerankError("RERANK_CONFIGURATION_INVALID", "The reranker rejected the request.")
                try: body = response.json(); rows = body["data"]
                except (ValueError, KeyError, TypeError) as error: raise RerankError("RERANK_RESPONSE_INVALID", "The reranker returned a malformed response.") from error
                return validate_rerank_results(rows, len(documents), top_k)
            raise RerankError("RERANK_PROVIDER_UNAVAILABLE", "The reranker is unavailable.", True)
        finally:
            if own: await client.aclose()


def create_rerank_provider(settings):
    if settings.rerank_provider == "disabled": return None
    if settings.rerank_provider == "deterministic": return DeterministicRerankProvider(settings.rerank_candidate_limit, settings.rerank_model)
    return VoyageRerankProvider(settings.voyage_api_key.get_secret_value() if settings.voyage_api_key else "", settings.rerank_model,
        settings.rerank_candidate_limit, settings.rerank_timeout_seconds, settings.rerank_max_attempts)


async def rerank_candidates(query: str, candidates: list[Any], settings, provider: RerankProvider | None = None,
                            top_k: int | None = None):
    started = time.perf_counter()
    selected_limit = min(top_k or settings.rerank_top_k, settings.rerank_top_k)
    metadata = provider.metadata() if provider else None
    if not provider: return candidates[:selected_limit], {"status": "disabled", "duration_ms": 0.0, "provider": None, "model": None, "reason": None, "attempts": 0}
    bounded_query = query[:settings.rerank_max_query_chars]
    bounded = [str(c.payload.get("content", ""))[:settings.rerank_max_candidate_chars] for c in candidates[:settings.rerank_candidate_limit]]
    if not bounded or len(bounded_query) + sum(len(text) for text in bounded) > settings.rerank_max_total_chars:
        raise RerankError("RERANK_INPUT_TOO_LARGE", "The reranker input is too large.")
    try:
        async with _provider_semaphore(settings):
            results = await provider.rerank(bounded_query, bounded, min(selected_limit, len(bounded)))
    except RerankError:
        raise
    by_index = {row.candidate_index: row for row in results}
    ordered = sorted(candidates[:len(bounded)], key=lambda c: (-by_index.get(candidates.index(c), RerankResult(0, -math.inf, 0)).score, c.identity))
    exact = [c for c in candidates if c.exact_match]
    selected, per_item = [], {}
    protected = max(exact, key=lambda x: x.combined_score) if exact else None
    selection_order = ([protected] if protected else []) + ordered
    for c in selection_order:
        if c in selected: continue
        item = str(c.payload.get("knowledge_item_id"))
        if per_item.get(item, 0) >= settings.retrieval_max_chunks_per_item: continue
        selected.append(c); per_item[item] = per_item.get(item, 0) + 1
        if len(selected) >= selected_limit: break
    for rank, c in enumerate(selected, 1):
        rr = by_index.get(candidates.index(c)); c.rerank_rank = rr.rank if rr else None; c.rerank_score = rr.score if rr else None; c.selection_reason = "exact_match_protected" if c.exact_match else "rerank_score"
    return selected, {"status": "completed", "duration_ms": round((time.perf_counter() - started) * 1000, 2), "provider": metadata.provider, "model": metadata.model, "reason": None, "attempts": getattr(provider, "last_attempts", 1)}
