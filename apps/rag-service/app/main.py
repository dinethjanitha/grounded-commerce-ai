import time
import asyncio
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .chunking import preview_chunks
from .dependencies import check_dependencies
from .models import (ChunkPreviewRequest, ChunkPreviewResponse, HealthResponse, ReadinessResponse,
                     RetrievalSearchRequest, RetrievalSearchResponse)
from .observability import logger
from .security import require_internal_api_key, require_tenant_id
from .catalog_worker import CatalogWorker, run_catalog_worker
from .faq_worker import FaqWorker, run_faq_worker
from .document_worker import DocumentWorker, run_document_worker
from .index_worker import IndexWorker, run_index_worker
from .config import get_settings
from .embeddings import EmbeddingError
from .retrieval import HybridRetriever, RetrievalError

VERSION = "0.1.0"


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI):
        settings = get_settings()
        stop = asyncio.Event()
        catalog_task = asyncio.create_task(run_catalog_worker(stop)) if settings.catalog_worker_enabled else None
        faq_task = asyncio.create_task(run_faq_worker(stop)) if settings.faq_worker_enabled else None
        document_task = asyncio.create_task(run_document_worker(stop)) if settings.document_worker_enabled else None
        index_task = asyncio.create_task(run_index_worker(stop)) if settings.index_worker_enabled else None
        yield
        stop.set()
        if catalog_task:
            await catalog_task
        if faq_task:
            await faq_task
        if document_task:
            await document_task
        if index_task:
            await index_task

    application = FastAPI(
        title="AI SaaS RAG Service",
        description="Internal document ingestion and domain-aware chunking service",
        version=VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )

    @application.middleware("http")
    async def request_context(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID", "").strip()[:100] or str(uuid4())
        request.state.request_id = request_id
        started = time.perf_counter()
        try:
            response: Response = await call_next(request)
        except Exception:
            logger.exception("request_failed", extra={"request_id": request_id, "path": request.url.path})
            raise
        response.headers["X-Request-ID"] = request_id
        logger.info(
            "request_completed",
            extra={
                "request_id": request_id,
                "tenant_id": request.headers.get("X-Tenant-ID"),
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": round((time.perf_counter() - started) * 1000, 2),
            },
        )
        return response

    @application.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={
                "error": "Validation Error",
                "details": [{key: item[key] for key in ("type", "loc", "msg") if key in item}
                            for item in error.errors()],
                "request_id": getattr(request.state, "request_id", None),
            },
        )

    @application.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        return HealthResponse(status="ok", service="ai-saas-rag-service", version=VERSION)

    @application.get(
        "/ready",
        response_model=ReadinessResponse,
        dependencies=[Depends(require_internal_api_key)],
    )
    async def ready(response: Response) -> ReadinessResponse:
        dependencies = await check_dependencies()
        is_ready = all(value == "ok" for value in dependencies.values())
        if not is_ready:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(
            status="ready" if is_ready else "not_ready",
            dependencies=dependencies,
        )

    @application.post(
        "/v1/chunks/preview",
        response_model=ChunkPreviewResponse,
        dependencies=[Depends(require_internal_api_key)],
    )
    async def chunk_preview(
        payload: ChunkPreviewRequest,
        tenant_id: UUID = Depends(require_tenant_id),
    ) -> ChunkPreviewResponse:
        chunks = preview_chunks(payload)
        return ChunkPreviewResponse(
            tenant_id=tenant_id,
            document_id=payload.document_id,
            chunks=chunks,
            chunk_count=len(chunks),
        )

    @application.post(
        "/v1/catalog-jobs/run-once",
        dependencies=[Depends(require_internal_api_key)],
    )
    async def run_catalog_job_once() -> dict:
        return await CatalogWorker().process_once()

    @application.post(
        "/v1/faq-jobs/run-once",
        dependencies=[Depends(require_internal_api_key)],
    )
    async def run_faq_job_once() -> dict:
        return await FaqWorker().process_once()

    @application.post(
        "/v1/document-jobs/run-once",
        dependencies=[Depends(require_internal_api_key)],
    )
    async def run_document_job_once() -> dict:
        return await DocumentWorker().process_once()

    @application.post(
        "/v1/index-jobs/run-once",
        dependencies=[Depends(require_internal_api_key)],
    )
    async def run_index_job_once() -> dict:
        worker = IndexWorker()
        try:
            return await worker.process_once()
        finally:
            await worker.close()

    @application.post(
        "/v1/retrieval/search",
        response_model=RetrievalSearchResponse,
        dependencies=[Depends(require_internal_api_key)],
    )
    async def retrieval_search(
        payload: RetrievalSearchRequest,
        request: Request,
        tenant_id: UUID = Depends(require_tenant_id),
    ) -> dict:
        retriever = None
        try:
            retriever = HybridRetriever()
            return await retriever.search(tenant_id, payload, getattr(request.state, "request_id", None))
        except RetrievalError as error:
            return JSONResponse(status_code=error.status_code, content={
                "error": "Retrieval Unavailable", "code": error.code,
                "request_id": getattr(request.state, "request_id", None),
            })
        except EmbeddingError as error:
            return JSONResponse(status_code=503, content={
                "error": "Retrieval Unavailable", "code": error.code,
            })
        except Exception as error:
            logger.exception("retrieval_failed", extra={"tenant_id": str(tenant_id), "error_type": type(error).__name__})
            return JSONResponse(status_code=503, content={
                "error": "Retrieval Unavailable", "code": "RETRIEVAL_DEPENDENCY_UNAVAILABLE",
            })
        finally:
            if retriever:
                await retriever.close()

    return application


app = create_app()
