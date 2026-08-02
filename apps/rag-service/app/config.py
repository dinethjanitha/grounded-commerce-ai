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

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
