import math

import httpx
import pytest
from unittest.mock import AsyncMock

from app.embeddings import (DeterministicEmbeddingProvider, EmbeddingError, VoyageEmbeddingProvider,
                            validate_embeddings)


@pytest.mark.asyncio
async def test_deterministic_provider_is_stable_and_separates_input_modes():
    provider = DeterministicEmbeddingProvider(16)
    first = await provider.embed_documents(["published fact"])
    second = await provider.embed_documents(["published fact"])
    query = await provider.embed_query("published fact")
    assert first == second
    assert first[0] != query
    assert len(first[0]) == 16
    assert provider.metadata().provider == "deterministic"


@pytest.mark.asyncio
async def test_voyage_preserves_response_order_and_input_type():
    requests = []
    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json={"data": [
            {"index": 1, "embedding": [0.0, 1.0]}, {"index": 0, "embedding": [1.0, 0.0]}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = VoyageEmbeddingProvider("secret", "voyage-4-lite", 2, client=client)
        vectors = await provider.embed_documents(["one", "two"])
    assert vectors == [[1.0, 0.0], [0.0, 1.0]]
    assert b'"input_type":"document"' in requests[0].content
    assert b'"output_dimension":2' in requests[0].content


@pytest.mark.asyncio
async def test_voyage_query_uses_query_input_mode():
    requests = []
    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [1.0, 0.0]}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = VoyageEmbeddingProvider("secret", "voyage-4-lite", 2, client=client)
        await provider.embed_query("wireless keyboard")
    assert b'"input_type":"query"' in requests[0].content


@pytest.mark.asyncio
async def test_voyage_authentication_failure_is_terminal():
    async def handler(_: httpx.Request):
        return httpx.Response(401, json={"detail": "not exposed"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = VoyageEmbeddingProvider("bad", "voyage-4-lite", 2, client=client)
        with pytest.raises(EmbeddingError) as caught:
            await provider.embed_documents(["fact"])
    assert caught.value.code == "EMBEDDING_AUTHENTICATION_FAILED"
    assert caught.value.retryable is False


@pytest.mark.asyncio
async def test_voyage_retries_rate_limits_and_preserves_result(monkeypatch):
    calls = 0
    async def handler(_: httpx.Request):
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(429,headers={"retry-after":"1"})
        return httpx.Response(200,json={"data":[{"index":0,"embedding":[1.0,0.0]}]})
    sleep = AsyncMock()
    monkeypatch.setattr("app.embeddings.asyncio.sleep",sleep)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider=VoyageEmbeddingProvider("secret","voyage-4-lite",2,max_attempts=2,client=client)
        assert await provider.embed_documents(["fact"]) == [[1.0,0.0]]
    assert calls == 2
    sleep.assert_awaited_once()


@pytest.mark.asyncio
async def test_voyage_retries_timeout_and_fails_configuration_permanently(monkeypatch):
    calls = 0
    async def timeout_then_success(_: httpx.Request):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise httpx.ReadTimeout("timed out")
        return httpx.Response(200,json={"data":[{"index":0,"embedding":[0.0,1.0]}]})
    monkeypatch.setattr("app.embeddings.asyncio.sleep",AsyncMock())
    async with httpx.AsyncClient(transport=httpx.MockTransport(timeout_then_success)) as client:
        provider=VoyageEmbeddingProvider("secret","voyage-4-lite",2,max_attempts=2,client=client)
        assert await provider.embed_query("fact") == [0.0,1.0]
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(400))) as client:
        provider=VoyageEmbeddingProvider("secret","invalid",2,max_attempts=3,client=client)
        with pytest.raises(EmbeddingError) as caught:
            await provider.embed_documents(["fact"])
    assert caught.value.code == "EMBEDDING_CONFIGURATION_INVALID"
    assert caught.value.retryable is False


def test_embedding_validation_rejects_counts_dimensions_and_non_finite_values():
    with pytest.raises(EmbeddingError, match="count"):
        validate_embeddings([], 1, 2)
    with pytest.raises(EmbeddingError, match="dimension"):
        validate_embeddings([[1.0]], 1, 2)
    with pytest.raises(EmbeddingError, match="value"):
        validate_embeddings([[math.nan, 0.0]], 1, 2)
