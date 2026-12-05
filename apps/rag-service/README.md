# Python RAG & Ingestion Service (`apps/rag-service`)

Internal Python 3.12 + FastAPI microservice responsible for asynchronous document parsing, domain-aware chunking, embedding generation, Qdrant vector indexing, and hybrid search + cross-encoder reranking.

- **Default Port:** `8000` (`RAG_PORT`)
- **Service Auth:** Requires `X-Internal-API-Key` (`RAG_INTERNAL_API_KEY`) and `X-Tenant-ID` headers on protected endpoints; public interactive API docs (`/docs`, `/redoc`, `/openapi.json`) are disabled by default.

---

## Architecture & Workers

Configured via [`app/config.py`](app/config.py) and wired in [`app/main.py`](app/main.py):

- **`CatalogWorker` (`app/catalog_worker.py`)**: Parses CSV product catalogs into structured item metadata & searchable chunks.
- **`FaqWorker` (`app/faq_worker.py`)**: Extracts Q&A pairs and flags conflicting duplicates for tenant review before publishing.
- **`DocumentWorker` (`app/document_worker.py`)**: Downloads uploaded PDFs/DOCX from MinIO/S3 (`boto3`), applies page/size safety bounds, and splits into cited chunks.
- **`IndexWorker` (`app/index_worker.py`)**: Embeds updated knowledge items (`deterministic` SHA-256 test vectors or `voyage`) and upserts tenant-isolated points to Qdrant.
- **`HybridRetriever` (`app/retrieval.py`)**: Combines tenant-filtered Qdrant vector search with reranking (`voyage` `rerank-2.5-lite` or deterministic fallback).

### HTTP Endpoints

| Method & Path | Auth Required | Purpose |
| --- | --- | --- |
| `GET /health` | None | Process liveness probe |
| `GET /ready` | `X-Internal-API-Key` | Checks PostgreSQL, Redis, Qdrant, and S3/MinIO readiness (`503` if degraded) |
| `POST /v1/chunks/preview` | `X-Internal-API-Key`, `X-Tenant-ID` | Previews chunking output before indexing |
| `POST /v1/catalog-jobs/run-once` | `X-Internal-API-Key` | Executes a single catalog ingestion pass |
| `POST /v1/faq-jobs/run-once` | `X-Internal-API-Key` | Executes a single FAQ ingestion pass |
| `POST /v1/document-jobs/run-once` | `X-Internal-API-Key` | Executes a single document parsing pass |
| `POST /v1/index-jobs/run-once` | `X-Internal-API-Key` | Executes a single vector indexing pass |
| `POST /v1/retrieval/search` | `X-Internal-API-Key`, `X-Tenant-ID` | Runs tenant-scoped hybrid search & reranking |

---

## Local Development & Testing

### Via Docker Compose (Recommended)

```bash
docker compose up -d rag-service
```

Run the container test suite:

```bash
npm run verify:module3.1
```

### Native Python 3.12+

```bash
cd apps/rag-service
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
pytest
```

Test suites under [`tests/`](tests) cover FastAPI endpoints (`test_api.py`), catalog parsing, FAQ ingestion, document chunking, embeddings, reranking, vector indexing, and hybrid retrieval.

