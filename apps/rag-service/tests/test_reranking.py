import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest

from app.reranking import (DeterministicRerankProvider, RerankError, RerankResult,
                           VoyageRerankProvider, create_rerank_provider, rerank_candidates, validate_rerank_results)
from app.retrieval import Candidate


def settings(**overrides):
    values = dict(rerank_top_k=3, rerank_candidate_limit=20, rerank_max_query_chars=8000,
                  rerank_max_candidate_chars=12000, rerank_max_total_chars=160000,
                  retrieval_max_chunks_per_item=2)
    values.update(overrides)
    return SimpleNamespace(**values)


def candidate(index, item=None, exact=False):
    return Candidate((f"r{index}", f"c{index}"), {"knowledge_item_id": item or f"i{index}",
        "revision_id": f"r{index}", "chunk_id": f"c{index}", "content": f"document {index} alpha",
        "chunk_type": "product", "title": f"Item {index}"}, semantic_score=.8, semantic_rank=index + 1,
        lexical_score=.4, lexical_rank=index + 1, exact_match=exact, combined_score=2-index/10,
        original_hybrid_rank=index + 1)


@pytest.mark.asyncio
async def test_deterministic_order_is_stable_and_bounded():
    provider = DeterministicRerankProvider()
    first = await provider.rerank("alpha", ["zeta", "alpha answer", "alpha other"], 2)
    second = await provider.rerank("alpha", ["zeta", "alpha answer", "alpha other"], 2)
    assert first == second
    assert len(first) == 2
    assert first[0].candidate_index in (1, 2)


@pytest.mark.asyncio
async def test_voyage_request_shape_and_response_mapping():
    def handler(request):
        assert request.headers["authorization"] == "Bearer secret"
        body = json.loads(request.content)
        assert body == {"query": "query", "documents": ["one", "two"], "model": "rerank-2.5-lite",
                        "top_k": 2, "return_documents": False, "truncation": False}
        return httpx.Response(200, json={"data": [{"index": 1, "relevance_score": .9}, {"index": 0, "relevance_score": .2}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = VoyageRerankProvider("secret", "rerank-2.5-lite", 20, 10, 3, client)
        assert await provider.rerank("query", ["one", "two"], 2) == [RerankResult(1, .9, 1), RerankResult(0, .2, 2)]


@pytest.mark.parametrize("rows", [
    [], [{"index": 0, "relevance_score": .5}],
    [{"index": 0, "relevance_score": .5}, {"index": 0, "relevance_score": .4}],
    [{"index": 0, "relevance_score": .5}, {"index": 3, "relevance_score": .4}],
    [{"index": "0", "relevance_score": .5}, {"index": 1, "relevance_score": .4}],
    [{"index": 0, "relevance_score": float("nan")}, {"index": 1, "relevance_score": .4}],
    [{"index": 0, "relevance_score": float("inf")}, {"index": 1, "relevance_score": .4}],
])
def test_response_validation_rejects_missing_duplicate_out_of_range_and_non_finite(rows):
    with pytest.raises(RerankError, match="invalid result set"):
        validate_rerank_results(rows, 2, 2)


@pytest.mark.asyncio
async def test_rate_limit_and_timeout_are_retried(monkeypatch):
    attempts = 0
    def rate_limited(_):
        nonlocal attempts; attempts += 1
        return httpx.Response(429 if attempts < 3 else 200, json={"data": [{"index": 0, "relevance_score": .8}]})
    monkeypatch.setattr("app.reranking.asyncio.sleep", AsyncMock())
    async with httpx.AsyncClient(transport=httpx.MockTransport(rate_limited)) as client:
        provider = VoyageRerankProvider("secret", "rerank-2.5-lite", 20, 10, 3, client)
        assert (await provider.rerank("q", ["d"], 1))[0].score == .8
    assert attempts == 3

    attempts = 0
    def timeout_then_success(_):
        nonlocal attempts; attempts += 1
        if attempts == 1: raise httpx.ReadTimeout("timeout")
        return httpx.Response(200, json={"data": [{"index": 0, "relevance_score": .7}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(timeout_then_success)) as client:
        provider = VoyageRerankProvider("secret", "rerank-2.5-lite", 20, 10, 2, client)
        assert (await provider.rerank("q", ["d"], 1))[0].score == .7


@pytest.mark.asyncio
async def test_exact_match_is_protected_and_scores_are_preserved():
    class ReverseProvider(DeterministicRerankProvider):
        async def rerank(self, query, documents, top_k):
            return [RerankResult(index, 1-index/10, rank) for rank, index in enumerate([0, 1, 2], 1)]
    rows = [candidate(0), candidate(1), candidate(2, exact=True), candidate(3)]
    selected, metadata = await rerank_candidates("alpha", rows, settings(), ReverseProvider())
    assert selected[0].identity == rows[2].identity
    assert selected[0].selection_reason == "exact_match_protected"
    assert selected[0].semantic_score == .8 and selected[0].combined_score == 1.8
    assert len(selected) == 3 and metadata["status"] == "completed"


@pytest.mark.asyncio
async def test_per_item_and_total_input_limits_are_enforced():
    rows = [candidate(0, "same"), candidate(1, "same"), candidate(2, "same"), candidate(3, "other")]
    selected, _ = await rerank_candidates("alpha", rows, settings(retrieval_max_chunks_per_item=1), DeterministicRerankProvider())
    assert sum(row.payload["knowledge_item_id"] == "same" for row in selected) == 1
    with pytest.raises(RerankError, match="too large"):
        await rerank_candidates("alpha", rows, settings(rerank_max_total_chars=5), DeterministicRerankProvider())


@pytest.mark.asyncio
async def test_authentication_and_malformed_json_are_safe_errors():
    with pytest.raises(RerankError) as missing:
        create_rerank_provider(SimpleNamespace(rerank_provider="voyage", voyage_api_key=None,
            rerank_model="rerank-2.5-lite", rerank_candidate_limit=20, rerank_timeout_seconds=10,
            rerank_max_attempts=3))
    assert missing.value.code == "RERANK_AUTHENTICATION_MISSING"
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(401))) as client:
        with pytest.raises(RerankError) as auth:
            await VoyageRerankProvider("secret", "model", 20, 10, 1, client).rerank("q", ["d"], 1)
        assert auth.value.code == "RERANK_AUTHENTICATION_FAILED"
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, content=b"{"))) as client:
        with pytest.raises(RerankError) as malformed:
            await VoyageRerankProvider("secret", "model", 20, 10, 1, client).rerank("q", ["d"], 1)
        assert malformed.value.code == "RERANK_RESPONSE_INVALID"
