from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, Field, StringConstraints


LanguageCode = Annotated[str, StringConstraints(pattern=r"^[A-Za-z]{2}(?:-[A-Za-z]{2})?$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HealthResponse(StrictModel):
    status: Literal["ok"]
    service: Literal["ai-saas-rag-service"]
    version: str


class ReadinessResponse(StrictModel):
    status: Literal["ready", "not_ready"]
    dependencies: dict[str, Literal["ok", "unavailable"]]


class ArticleChunkRequest(StrictModel):
    kind: Literal["article", "policy"]
    document_id: UUID
    title: str = Field(min_length=2, max_length=255)
    language: LanguageCode = "en"
    content: str = Field(min_length=1, max_length=2_000_000)


class FaqItem(StrictModel):
    question: str = Field(min_length=1, max_length=2_000)
    answer: str = Field(min_length=1, max_length=20_000)
    category: str | None = Field(default=None, max_length=100)


class FaqChunkRequest(StrictModel):
    kind: Literal["faq"]
    document_id: UUID
    title: str = Field(min_length=2, max_length=255)
    language: LanguageCode = "en"
    items: list[FaqItem] = Field(min_length=1, max_length=5_000)


class ProductItem(StrictModel):
    sku: str | None = Field(default=None, max_length=120)
    name: str = Field(min_length=1, max_length=500)
    description: str | None = Field(default=None, max_length=20_000)
    price: str | None = Field(default=None, max_length=100)
    currency: str | None = Field(default=None, max_length=10)
    availability: str | None = Field(default=None, max_length=100)
    category: str | None = Field(default=None, max_length=200)
    image_url: AnyHttpUrl | None = None
    product_url: AnyHttpUrl | None = None


class ProductChunkRequest(StrictModel):
    kind: Literal["product"]
    document_id: UUID
    title: str = Field(min_length=2, max_length=255)
    language: LanguageCode = "en"
    items: list[ProductItem] = Field(min_length=1, max_length=20_000)


ChunkPreviewRequest = Annotated[
    ArticleChunkRequest | FaqChunkRequest | ProductChunkRequest,
    Field(discriminator="kind"),
]


class ChunkPreview(StrictModel):
    id: UUID
    index: int = Field(ge=0)
    kind: Literal["article", "policy", "faq", "product"]
    content: str
    content_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    estimated_tokens: int = Field(ge=1)
    metadata: dict[str, Any]


class ChunkPreviewResponse(StrictModel):
    tenant_id: UUID
    document_id: UUID
    chunks: list[ChunkPreview]
    chunk_count: int = Field(ge=1)
