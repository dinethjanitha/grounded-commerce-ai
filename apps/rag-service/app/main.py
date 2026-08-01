import time
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .chunking import preview_chunks
from .dependencies import check_dependencies
from .models import ChunkPreviewRequest, ChunkPreviewResponse, HealthResponse, ReadinessResponse
from .observability import logger
from .security import require_internal_api_key, require_tenant_id

VERSION = "0.1.0"


def create_app() -> FastAPI:
    application = FastAPI(
        title="AI SaaS RAG Service",
        description="Internal document ingestion and domain-aware chunking service",
        version=VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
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
                "details": error.errors(),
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

    return application


app = create_app()
