from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    environment: Literal["development", "test", "production"] = "development"
    rag_port: int = Field(default=8000, ge=1, le=65535)
    rag_internal_api_key: SecretStr = Field(min_length=32)
    database_url: str = Field(min_length=1)
    redis_url: str = Field(min_length=1)
    qdrant_url: str = Field(min_length=1)
    qdrant_api_key: SecretStr = Field(min_length=16)
    qdrant_timeout_seconds: float = Field(default=30, ge=1, le=120)
    dependency_timeout_seconds: float = Field(default=3.0, ge=0.1, le=30.0)
    s3_endpoint: str | None = None
    s3_bucket_name: str = "saas-knowledge-uploads"
    s3_access_key_id: SecretStr | None = None
    s3_secret_access_key: SecretStr | None = None
    s3_region: str = "us-east-1"
    catalog_worker_enabled: bool = False
    catalog_worker_poll_seconds: float = Field(default=2.0, ge=0.25, le=60)
    catalog_worker_stale_seconds: int = Field(default=300, ge=30, le=3600)
    catalog_max_file_bytes: int = Field(default=52_428_800, ge=1024, le=52_428_800)
    catalog_max_rows: int = Field(default=20_000, ge=1, le=100_000)
    catalog_max_columns: int = Field(default=100, ge=2, le=1_000)
    catalog_max_cell_chars: int = Field(default=20_000, ge=100, le=100_000)
    faq_worker_enabled: bool = False
    faq_worker_poll_seconds: float = Field(default=2.0, ge=0.25, le=60)
    faq_worker_stale_seconds: int = Field(default=300, ge=30, le=3600)
    faq_max_file_bytes: int = Field(default=52_428_800, ge=1024, le=52_428_800)
    faq_max_pairs: int = Field(default=5_000, ge=1, le=100_000)
    faq_max_cell_chars: int = Field(default=20_000, ge=100, le=100_000)
    document_worker_enabled: bool = False
    document_worker_poll_seconds: float = Field(default=2.0, ge=0.25, le=60)
    document_worker_stale_seconds: int = Field(default=300, ge=30, le=3600)
    document_max_file_bytes: int = Field(default=52_428_800, ge=1024, le=52_428_800)
    document_max_pdf_pages: int = Field(default=500, ge=1, le=2_000)
    document_max_text_chars: int = Field(default=5_000_000, ge=1_000, le=20_000_000)
    document_max_blocks: int = Field(default=10_000, ge=1, le=100_000)
    document_max_block_chars: int = Field(default=50_000, ge=100, le=200_000)
    document_max_docx_entries: int = Field(default=2_000, ge=10, le=10_000)
    document_max_docx_uncompressed_bytes: int = Field(default=104_857_600, ge=1024, le=524_288_000)
    document_processing_timeout_seconds: float = Field(default=30, ge=1, le=120)
    embedding_provider: Literal["voyage", "deterministic"] = "voyage"
    embedding_model: str = Field(default="voyage-4-lite", min_length=1, max_length=120)
    embedding_dimension: int = Field(default=1024, ge=1, le=8192)
    voyage_api_key: SecretStr | None = None
    embedding_texts_per_request: int = Field(default=64, ge=1, le=1000)
    embedding_max_estimated_tokens: int = Field(default=100_000, ge=1000, le=1_000_000)
    embedding_concurrency: int = Field(default=2, ge=1, le=16)
    embedding_timeout_seconds: float = Field(default=30, ge=1, le=120)
    embedding_retry_attempts: int = Field(default=3, ge=1, le=8)
    qdrant_upsert_batch_size: int = Field(default=128, ge=1, le=1000)
    index_max_chunks_per_job: int = Field(default=10_000, ge=1, le=100_000)
    index_worker_enabled: bool = False
    index_worker_poll_seconds: float = Field(default=2, ge=0.25, le=60)
    index_worker_stale_seconds: int = Field(default=300, ge=30, le=3600)
    retrieval_timeout_seconds: float = Field(default=12, ge=1, le=60)
    retrieval_max_candidates: int = Field(default=100, ge=10, le=500)
    retrieval_candidate_multiplier: int = Field(default=5, ge=2, le=20)
    retrieval_max_chunks_per_item: int = Field(default=2, ge=1, le=10)
    retrieval_semantic_min_score: float = Field(default=0.2, ge=-1, le=1)
    rerank_provider: Literal["voyage", "deterministic", "disabled"] = "voyage"
    rerank_model: str = Field(default="rerank-2.5-lite", min_length=1, max_length=120)
    rerank_candidate_limit: int = Field(default=20, ge=3, le=100)
    rerank_top_k: int = Field(default=3, ge=1, le=10)
    rerank_timeout_seconds: float = Field(default=10, ge=1, le=60)
    rerank_max_attempts: int = Field(default=3, ge=1, le=8)
    rerank_concurrency: int = Field(default=2, ge=1, le=16)
    rerank_max_query_chars: int = Field(default=8_000, ge=100, le=50_000)
    rerank_max_candidate_chars: int = Field(default=12_000, ge=100, le=100_000)
    rerank_max_total_chars: int = Field(default=160_000, ge=1_000, le=1_000_000)

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
