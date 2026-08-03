import httpx
import pytest

from app.main import app

INTERNAL_KEY = "test-internal-key-that-is-at-least-32-characters"
TENANT_ID = "22222222-2222-4222-8222-222222222222"
DOCUMENT_ID = "11111111-1111-4111-8111-111111111111"


@pytest.fixture
def client():
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_health_is_public_and_returns_request_id(client):
    async with client:
        response = await client.get("/health", headers={"X-Request-ID": "test-request"})

    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.headers["X-Request-ID"] == "test-request"


@pytest.mark.asyncio
async def test_internal_endpoint_rejects_missing_key(client):
    async with client:
        response = await client.post(
            "/v1/chunks/preview",
            headers={"X-Tenant-ID": TENANT_ID},
            json={
                "kind": "faq",
                "document_id": DOCUMENT_ID,
                "title": "FAQs",
                "items": [{"question": "Do you deliver?", "answer": "Yes."}],
            },
        )

    assert response.status_code == 401
    assert response.json()["detail"] == "Internal service authentication failed."


@pytest.mark.asyncio
async def test_chunk_preview_requires_tenant_and_returns_domain_chunks(client):
    async with client:
        response = await client.post(
            "/v1/chunks/preview",
            headers={"X-Internal-API-Key": INTERNAL_KEY, "X-Tenant-ID": TENANT_ID},
            json={
                "kind": "faq",
                "document_id": DOCUMENT_ID,
                "title": "FAQs",
                "items": [{"question": "Do you deliver?", "answer": "Yes."}],
            },
        )

    assert response.status_code == 200
    assert response.json()["tenant_id"] == TENANT_ID
    assert response.json()["chunk_count"] == 1
    assert response.json()["chunks"][0]["kind"] == "faq"
    assert response.json()["chunks"][0]["metadata"]["question"] == "Do you deliver?"


@pytest.mark.asyncio
async def test_invalid_tenant_header_is_rejected(client):
    async with client:
        response = await client.post(
            "/v1/chunks/preview",
            headers={"X-Internal-API-Key": INTERNAL_KEY, "X-Tenant-ID": "not-a-uuid"},
            json={
                "kind": "faq",
                "document_id": DOCUMENT_ID,
                "title": "FAQs",
                "items": [{"question": "Do you deliver?", "answer": "Yes."}],
            },
        )

    assert response.status_code == 400


@pytest.mark.asyncio
async def test_retrieval_rejects_empty_and_oversized_queries_before_provider_access(client):
    headers = {"X-Internal-API-Key": INTERNAL_KEY, "X-Tenant-ID": TENANT_ID}
    async with client:
        empty = await client.post("/v1/retrieval/search", headers=headers, json={"query": ""})
        oversized = await client.post("/v1/retrieval/search", headers=headers, json={"query": "x" * 2001})
    assert empty.status_code == 422
    assert oversized.status_code == 422
