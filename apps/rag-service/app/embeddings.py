import asyncio
import hashlib
import math
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal

import httpx


InputMode = Literal["document", "query"]


@dataclass(frozen=True)
class EmbeddingMetadata:
    provider: str
    model: str
    dimension: int
    distance_metric: str
    configuration_generation: str
    document_input_mode: str | None = "document"
    query_input_mode: str | None = "query"

    @property
    def configuration_checksum(self) -> str:
        raw = "|".join((self.provider, self.model, str(self.dimension), self.distance_metric,
                        self.configuration_generation, self.document_input_mode or "", self.query_input_mode or ""))
        return hashlib.sha256(raw.encode()).hexdigest()


class EmbeddingError(RuntimeError):
    def __init__(self, code: str, message: str, retryable: bool):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


class EmbeddingProvider(ABC):
    @abstractmethod
    async def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    @abstractmethod
    async def embed_query(self, text: str) -> list[float]: ...

    @abstractmethod
    def metadata(self) -> EmbeddingMetadata: ...


def validate_embeddings(vectors: list[list[float]], expected_count: int, dimension: int) -> list[list[float]]:
    if len(vectors) != expected_count:
        raise EmbeddingError("EMBEDDING_COUNT_MISMATCH", "The embedding provider returned an invalid result count.", False)
    for vector in vectors:
        if len(vector) != dimension:
            raise EmbeddingError("EMBEDDING_DIMENSION_MISMATCH", "The embedding provider returned an invalid vector dimension.", False)
        if not all(isinstance(value, (int, float)) and math.isfinite(value) for value in vector):
            raise EmbeddingError("EMBEDDING_VALUE_INVALID", "The embedding provider returned an invalid vector value.", False)
    return vectors


class DeterministicEmbeddingProvider(EmbeddingProvider):
    def __init__(self, dimension: int = 1024):
        self._metadata = EmbeddingMetadata("deterministic", "sha256-test-v1", dimension, "Cosine", "1")

    def metadata(self) -> EmbeddingMetadata:
        return self._metadata

    def _embed(self, text: str, mode: InputMode) -> list[float]:
        seed = hashlib.sha256(f"{mode}\0{text}".encode()).digest()
        vector = [((seed[index % len(seed)] / 255.0) * 2.0) - 1.0 for index in range(self._metadata.dimension)]
        norm = math.sqrt(sum(value * value for value in vector)) or 1.0
        return [value / norm for value in vector]

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._embed(text, "document") for text in texts]

    async def embed_query(self, text: str) -> list[float]:
        return self._embed(text, "query")


class VoyageEmbeddingProvider(EmbeddingProvider):
    endpoint = "https://api.voyageai.com/v1/embeddings"

    def __init__(self, api_key: str, model: str, dimension: int, timeout_seconds: float = 30,
                 max_attempts: int = 3, client: httpx.AsyncClient | None = None):
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds
        self.max_attempts = max_attempts
        self._client = client
        self._metadata = EmbeddingMetadata("voyage", model, dimension, "Cosine", "voyage-api-v1")

    def metadata(self) -> EmbeddingMetadata:
        return self._metadata

    async def _embed(self, texts: list[str], input_type: InputMode) -> list[list[float]]:
        if not texts or len(texts) > 1000 or any(not text.strip() for text in texts):
            raise EmbeddingError("EMBEDDING_INPUT_INVALID", "The embedding input is invalid.", False)
        own_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_seconds)
        try:
            for attempt in range(1, self.max_attempts + 1):
                try:
                    response = await client.post(self.endpoint, headers={"Authorization": f"Bearer {self.api_key}"},
                        json={"input": texts, "model": self._metadata.model, "input_type": input_type,
                              "output_dimension": self._metadata.dimension, "output_dtype": "float"})
                except (httpx.TimeoutException, httpx.NetworkError) as error:
                    if attempt == self.max_attempts:
                        raise EmbeddingError("EMBEDDING_NETWORK_ERROR", "The embedding provider is unavailable.", True) from error
                    await asyncio.sleep(min(8, 2 ** (attempt - 1)))
                    continue
                if response.status_code in (401, 403):
                    raise EmbeddingError("EMBEDDING_AUTHENTICATION_FAILED", "Embedding provider authentication failed.", False)
                if response.status_code in (400, 404, 413, 422):
                    raise EmbeddingError("EMBEDDING_CONFIGURATION_INVALID", "The embedding provider rejected the configuration or input.", False)
                if response.status_code == 429 or response.status_code >= 500:
                    if attempt == self.max_attempts:
                        raise EmbeddingError("EMBEDDING_PROVIDER_UNAVAILABLE", "The embedding provider is temporarily unavailable.", True)
                    retry_after = response.headers.get("retry-after")
                    await asyncio.sleep(min(30, float(retry_after) if retry_after and retry_after.isdigit() else 2 ** (attempt - 1)))
                    continue
                if response.status_code >= 400:
                    raise EmbeddingError("EMBEDDING_PROVIDER_REJECTED", "The embedding provider rejected the request.", False)
                try:
                    payload = response.json()
                    rows = sorted(payload["data"], key=lambda row: row["index"])
                    vectors = [row["embedding"] for row in rows]
                except (KeyError, TypeError, ValueError) as error:
                    raise EmbeddingError("EMBEDDING_RESPONSE_INVALID", "The embedding provider returned a malformed response.", False) from error
                return validate_embeddings(vectors, len(texts), self._metadata.dimension)
            raise AssertionError("unreachable")
        finally:
            if own_client:
                await client.aclose()

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return await self._embed(texts, "document")

    async def embed_query(self, text: str) -> list[float]:
        return (await self._embed([text], "query"))[0]


def create_embedding_provider(settings) -> EmbeddingProvider:
    if settings.embedding_provider == "deterministic":
        return DeterministicEmbeddingProvider(settings.embedding_dimension)
    if settings.embedding_provider == "voyage":
        if not settings.voyage_api_key:
            raise EmbeddingError("EMBEDDING_AUTHENTICATION_MISSING", "Voyage embedding credentials are not configured.", False)
        return VoyageEmbeddingProvider(settings.voyage_api_key.get_secret_value(), settings.embedding_model,
                                       settings.embedding_dimension, settings.embedding_timeout_seconds,
                                       settings.embedding_retry_attempts)
    raise EmbeddingError("EMBEDDING_PROVIDER_UNSUPPORTED", "The configured embedding provider is unsupported.", False)
