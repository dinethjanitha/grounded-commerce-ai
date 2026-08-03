import asyncio
import json
import socket
import uuid
from contextlib import suppress
from typing import Any

import asyncpg
from qdrant_client import AsyncQdrantClient, models

from .config import Settings, get_settings
from .embeddings import EmbeddingError, EmbeddingProvider, create_embedding_provider
from .observability import logger
from .vector_index import (TenantQdrantIndex, build_index_chunks, configuration_checksum,
                           content_set_checksum, deterministic_point_id, point_payload)


class IndexWorker:
    def __init__(self, settings: Settings | None = None, provider: EmbeddingProvider | None = None,
                 qdrant_client: AsyncQdrantClient | None = None):
        self.settings = settings or get_settings()
        self.provider = provider or create_embedding_provider(self.settings)
        self.worker_id = f"{socket.gethostname()}:{uuid.uuid4().hex[:12]}"
        self.client = qdrant_client or AsyncQdrantClient(url=self.settings.qdrant_url,
            api_key=self.settings.qdrant_api_key.get_secret_value(), timeout=self.settings.qdrant_timeout_seconds)
        self.index = TenantQdrantIndex(self.client)

    async def close(self):
        await self.client.close()

    async def ensure_generation(self, connection) -> dict[str, Any]:
        metadata = self.provider.metadata()
        checksum = configuration_checksum(metadata)
        generation = await connection.fetchrow("SELECT * FROM embedding_index_generations WHERE configuration_checksum=$1", checksum)
        if not generation:
            generation = await connection.fetchrow("""INSERT INTO embedding_index_generations
              (logical_name,physical_collection_name,generation,provider,model,dimension,distance_metric,
               document_input_mode,query_input_mode,configuration_checksum,status)
              SELECT 'tenant_knowledge', 'tenant_knowledge_g'||(COALESCE(MAX(generation),0)+1)||'_'||left($1,12),
                COALESCE(MAX(generation),0)+1,$2,$3,$4,$5,$6,$7,$1,'building'
              FROM embedding_index_generations RETURNING *""", checksum, metadata.provider, metadata.model,
                metadata.dimension, metadata.distance_metric, metadata.document_input_mode, metadata.query_input_mode)
        generation = dict(generation)
        await self.index.ensure_collection(generation["physical_collection_name"], generation["dimension"], generation["distance_metric"])
        await connection.execute("SELECT reconcile_embedding_generation($1)",generation["id"])
        return generation

    async def process_once(self) -> dict[str, Any]:
        connection = await asyncpg.connect(self.settings.database_url)
        try:
            generation = await self.ensure_generation(connection)
            claim = await connection.fetchrow("SELECT * FROM claim_knowledge_job($1,$2,$3)", self.worker_id,
                                              generation["id"], self.settings.index_worker_stale_seconds)
            if not claim:
                await self._maybe_activate(connection, generation)
                return {"status": "idle"}
            job = dict(claim)
            try:
                if job["job_type"] == "delete":
                    await self._delete(connection, job)
                else:
                    await self._index(connection, job, generation)
                await self._maybe_activate(connection, generation)
                return {"status": "completed", "job_id": str(job["job_id"])}
            except EmbeddingError as error:
                await self._fail(connection, job, error.code, str(error), error.retryable)
                return {"status": "retrying" if error.retryable else "failed", "job_id": str(job["job_id"]), "error_code": error.code}
            except Exception as error:
                logger.exception("knowledge_index_job_failed", extra={"job_id": str(job["job_id"]), "tenant_id": str(job["tenant_id"]), "error_type": type(error).__name__})
                await self._fail(connection, job, "INDEX_INFRASTRUCTURE_ERROR", "The vector index is temporarily unavailable.", True)
                return {"status": "retrying", "job_id": str(job["job_id"])}
        finally:
            await connection.close()

    async def _tenant_transaction(self, connection, tenant_id):
        transaction = connection.transaction()
        await transaction.start()
        await connection.execute("SELECT set_config('app.current_tenant_id',$1,true)", str(tenant_id))
        return transaction

    async def _load_revision(self, connection, job):
        transaction = await self._tenant_transaction(connection, job["tenant_id"])
        try:
            row = await connection.fetchrow("""SELECT v.*,i.kind,i.source_type,i.source_document_id,i.language,i.status AS item_status,
              i.published_version,i.tags,i.metadata FROM knowledge_item_versions v JOIN knowledge_items i
              ON i.id=v.knowledge_item_id AND i.tenant_id=v.tenant_id WHERE v.id=$1""", job["version_id"])
            chunks = []
            if row and row["kind"] in ("article", "policy"):
                structured = json.loads(row["structured_data"]) if isinstance(row["structured_data"], str) else row["structured_data"]
                source = (structured or {}).get("source")
                import_id = source.get("document_import_id") if isinstance(source, dict) else None
                if import_id:
                    chunks = await connection.fetch("""SELECT *,COALESCE(corrected_content,content) AS effective_content
                      FROM document_import_chunks WHERE document_import_id=$1 AND review_decision='include' ORDER BY chunk_index""", uuid.UUID(str(import_id)))
            await transaction.commit()
            revision = dict(row) if row else None
            if revision and isinstance(revision.get("structured_data"), str):
                revision["structured_data"] = json.loads(revision["structured_data"])
            return revision, [dict(item) for item in chunks]
        except Exception:
            await transaction.rollback(); raise

    async def _index(self, connection, job, generation):
        revision, document_chunks = await self._load_revision(connection, job)
        if not revision or revision["item_status"] != "published" or int(revision["published_version"]) != int(revision["version"]):
            await self._cancel(connection, job, "REVISION_NOT_ELIGIBLE"); return
        chunks = build_index_chunks(revision, document_chunks)
        if len(chunks) > self.settings.index_max_chunks_per_job:
            raise EmbeddingError("EMBEDDING_CHUNK_LIMIT_EXCEEDED", "The revision exceeds the indexing chunk limit.", False)
        await connection.execute("SELECT heartbeat_knowledge_job($1,$2,'embedding',25)", job["job_id"], job["lease_token"])
        batches = [chunks[start:start+self.settings.embedding_texts_per_request]
                   for start in range(0,len(chunks),self.settings.embedding_texts_per_request)]
        semaphore = asyncio.Semaphore(self.settings.embedding_concurrency)
        async def embed_batch(batch):
            if sum(max(1, len(chunk.text)//4) for chunk in batch) > self.settings.embedding_max_estimated_tokens:
                raise EmbeddingError("EMBEDDING_BATCH_TOKEN_LIMIT", "An embedding batch exceeds the configured token limit.", False)
            async with semaphore:
                return await self.provider.embed_documents([chunk.text for chunk in batch])
        embedded_batches = await asyncio.gather(*(embed_batch(batch) for batch in batches))
        vectors = [vector for batch in embedded_batches for vector in batch]
        await connection.execute("SELECT heartbeat_knowledge_job($1,$2,'uploading',65)", job["job_id"], job["lease_token"])
        payload_time = None
        points = [models.PointStruct(id=deterministic_point_id(str(job["tenant_id"]), str(job["version_id"]), chunk.chunk_id),
            vector=vector, payload=point_payload(revision, chunk, self.provider.metadata(), generation["generation"], payload_time))
            for chunk, vector in zip(chunks, vectors, strict=True)]
        for start in range(0, len(points), self.settings.qdrant_upsert_batch_size):
            await self.index.upsert(generation["physical_collection_name"], str(job["tenant_id"]), points[start:start+self.settings.qdrant_upsert_batch_size])
        actual = await self.index.count(generation["physical_collection_name"], str(job["tenant_id"]), revision_id=str(job["version_id"]))
        if actual != len(points):
            raise EmbeddingError("QDRANT_POINT_COUNT_MISMATCH", "The vector index point count could not be verified.", True)
        transaction = await self._tenant_transaction(connection, job["tenant_id"])
        committed = False
        old_versions = []
        try:
            current = await connection.fetchrow("SELECT status,published_version FROM knowledge_items WHERE id=$1 FOR UPDATE", job["knowledge_item_id"])
            if not current or current["status"] != "published" or int(current["published_version"]) != int(revision["version"]):
                await transaction.rollback()
                await self.index.delete(generation["physical_collection_name"], str(job["tenant_id"]), revision_id=str(job["version_id"]))
                await self._cancel(connection, job, "REVISION_BECAME_STALE"); return
            await connection.execute("""UPDATE knowledge_indexed_revisions SET deactivated_at=CURRENT_TIMESTAMP
              WHERE knowledge_item_id=$1 AND generation_id=$2 AND deactivated_at IS NULL""", job["knowledge_item_id"], generation["id"])
            await connection.execute("DELETE FROM knowledge_lexical_chunks WHERE knowledge_item_id=$1 AND generation_id=$2",
                                     job["knowledge_item_id"], generation["id"])
            structured = revision.get("structured_data") or {}
            lexical_rows = []
            for chunk in chunks:
                metadata = chunk.metadata
                source = metadata.get("source") or structured.get("source")
                if isinstance(source, dict):
                    source = source.get("label") or source.get("filename") or source.get("url")
                lexical_rows.append((job["tenant_id"], job["knowledge_item_id"], job["version_id"], generation["id"],
                    chunk.chunk_id, chunk.chunk_type, revision["title"], chunk.text, revision.get("language", "en"),
                    metadata.get("category") or structured.get("category"), source,
                    metadata.get("availability") or structured.get("availability"),
                    metadata.get("sku") or structured.get("sku"),
                    metadata.get("product_code") or structured.get("product_code") or structured.get("code"),
                    metadata.get("name") or structured.get("name") or revision["title"], json.dumps(metadata)))
            await connection.executemany("""INSERT INTO knowledge_lexical_chunks
              (tenant_id,knowledge_item_id,version_id,generation_id,chunk_id,chunk_type,title,content,language,
               category,source,availability,sku,product_code,product_name,metadata)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)""", lexical_rows)
            await connection.execute("""INSERT INTO knowledge_indexed_revisions
              (tenant_id,knowledge_item_id,version_id,generation_id,content_checksum,configuration_checksum,expected_point_count,actual_point_count)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$7) ON CONFLICT (tenant_id,version_id,generation_id) DO UPDATE SET
              content_checksum=EXCLUDED.content_checksum,expected_point_count=EXCLUDED.expected_point_count,
              actual_point_count=EXCLUDED.actual_point_count,indexed_at=CURRENT_TIMESTAMP,deactivated_at=NULL""",
              job["tenant_id"],job["knowledge_item_id"],job["version_id"],generation["id"],content_set_checksum(chunks),
              configuration_checksum(self.provider.metadata()),len(points))
            old_versions = await connection.fetch("SELECT version_id FROM knowledge_indexed_revisions WHERE knowledge_item_id=$1 AND generation_id=$2 AND deactivated_at IS NOT NULL",
                                                  job["knowledge_item_id"],generation["id"])
            await connection.execute("""UPDATE knowledge_jobs SET status='completed',stage='completed',progress=100,
              expected_point_count=$3,actual_point_count=$3,content_checksum=$4,configuration_checksum=$5,
              completed_at=CURRENT_TIMESTAMP,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=$1 AND lease_token=$2""",
              job["job_id"],job["lease_token"],len(points),content_set_checksum(chunks),configuration_checksum(self.provider.metadata()))
            await transaction.commit()
            committed = True
        except Exception:
            if not committed:
                with suppress(Exception): await transaction.rollback()
            raise
        for row in old_versions:
            await self.index.delete(generation["physical_collection_name"], str(job["tenant_id"]), revision_id=str(row["version_id"]))

    async def _delete(self, connection, job):
        generations = await connection.fetch("SELECT physical_collection_name FROM embedding_index_generations WHERE status IN ('building','active','draining')")
        for generation in generations:
            await self.index.delete(generation["physical_collection_name"], str(job["tenant_id"]), knowledge_item_id=str(job["knowledge_item_id"]))
        transaction = await self._tenant_transaction(connection, job["tenant_id"])
        try:
            await connection.execute("UPDATE knowledge_indexed_revisions SET deactivated_at=COALESCE(deactivated_at,CURRENT_TIMESTAMP) WHERE knowledge_item_id=$1",job["knowledge_item_id"])
            await connection.execute("DELETE FROM knowledge_lexical_chunks WHERE knowledge_item_id=$1", job["knowledge_item_id"])
            await connection.execute("UPDATE knowledge_jobs SET status='completed',stage='completed',progress=100,expected_point_count=0,actual_point_count=0,completed_at=CURRENT_TIMESTAMP,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=$1 AND lease_token=$2",job["job_id"],job["lease_token"])
            await transaction.commit()
        except Exception: await transaction.rollback(); raise

    async def _cancel(self, connection, job, code):
        transaction = await self._tenant_transaction(connection,job["tenant_id"])
        try:
            await connection.execute("UPDATE knowledge_jobs SET status='cancelled',stage='cancelled',error_code=$3,error_message='The indexing job is no longer eligible.',completed_at=CURRENT_TIMESTAMP,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=$1 AND lease_token=$2",job["job_id"],job["lease_token"],code)
            await transaction.commit()
        except Exception: await transaction.rollback(); raise

    async def _fail(self, connection, job, code, message, retryable):
        delay = min(300, 5 * (2 ** max(0, int(job["attempts"])-1)))
        transaction = await self._tenant_transaction(connection,job["tenant_id"])
        try:
            await connection.execute("""UPDATE knowledge_jobs SET status=CASE WHEN $3 AND attempts<max_attempts THEN 'queued' ELSE 'failed' END,
              stage=CASE WHEN $3 AND attempts<max_attempts THEN 'retry_wait' ELSE 'failed' END,retryable=$3,error_code=$4,error_message=$5,
              available_at=CURRENT_TIMESTAMP+make_interval(secs=>$6),next_retry_at=CASE WHEN $3 AND attempts<max_attempts THEN CURRENT_TIMESTAMP+make_interval(secs=>$6) END,
              completed_at=CASE WHEN NOT $3 OR attempts>=max_attempts THEN CURRENT_TIMESTAMP END,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL
              WHERE id=$1 AND lease_token=$2""",job["job_id"],job["lease_token"],retryable,code,message[:500],delay)
            await transaction.commit()
        except Exception: await transaction.rollback(); raise

    async def _maybe_activate(self, connection, generation):
        await connection.execute("SELECT activate_embedding_generation_if_ready($1)",generation["id"])


async def run_index_worker(stop: asyncio.Event):
    settings = get_settings(); worker = IndexWorker(settings)
    try:
        while not stop.is_set():
            try:
                result = await worker.process_once()
                if result["status"] == "idle": await asyncio.wait_for(stop.wait(), timeout=settings.index_worker_poll_seconds)
            except TimeoutError: pass
            except asyncio.CancelledError: raise
            except Exception:
                logger.exception("index_worker_loop_failed")
                with suppress(TimeoutError): await asyncio.wait_for(stop.wait(), timeout=settings.index_worker_poll_seconds)
    finally: await worker.close()
