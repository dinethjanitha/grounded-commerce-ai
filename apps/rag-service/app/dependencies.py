import asyncio

import asyncpg
from qdrant_client import AsyncQdrantClient
from redis.asyncio import Redis

from .config import Settings, get_settings


async def check_dependencies(settings: Settings | None = None) -> dict[str, str]:
    settings = settings or get_settings()
    timeout = settings.dependency_timeout_seconds

    async def postgres_check() -> None:
        connection = await asyncpg.connect(settings.database_url, timeout=timeout)
        try:
            await connection.execute("SELECT 1")
        finally:
            await connection.close()

    async def redis_check() -> None:
        client = Redis.from_url(settings.redis_url, socket_timeout=timeout)
        try:
            await client.ping()
        finally:
            await client.aclose()

    async def qdrant_check() -> None:
        client = AsyncQdrantClient(
            url=settings.qdrant_url,
            api_key=settings.qdrant_api_key.get_secret_value(),
            timeout=timeout,
        )
        try:
            await client.get_collections()
        finally:
            await client.close()

    names = ("postgres", "redis", "qdrant")
    results = await asyncio.gather(
        postgres_check(), redis_check(), qdrant_check(), return_exceptions=True,
    )
    for result in results:
        if isinstance(result, asyncio.CancelledError):
            raise result
    return {
        name: "unavailable" if isinstance(result, Exception) else "ok"
        for name, result in zip(names, results, strict=True)
    }
