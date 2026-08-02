from __future__ import annotations

import asyncio
import json
import hashlib
import socket
import uuid
from contextlib import suppress
from typing import Any

import asyncpg
import boto3
from botocore.config import Config

from .config import Settings, get_settings
from .document_parser import DocumentParseError, PARSER_VERSION, build_hierarchical_chunks, parse_document
from .observability import logger


class DocumentWorker:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.worker_id = f"{socket.gethostname()}:{uuid.uuid4().hex[:12]}"

    def _s3(self):
        access = self.settings.s3_access_key_id.get_secret_value() if self.settings.s3_access_key_id else None
        secret = self.settings.s3_secret_access_key.get_secret_value() if self.settings.s3_secret_access_key else None
        return boto3.client(
            "s3", endpoint_url=self.settings.s3_endpoint, region_name=self.settings.s3_region,
            aws_access_key_id=access, aws_secret_access_key=secret,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )

    def _download(self, key: str, declared_size: int) -> bytes:
        if declared_size > self.settings.document_max_file_bytes:
            raise DocumentParseError("DOCUMENT_FILE_LIMIT_EXCEEDED", "The document exceeds the configured file limit.")
        response = self._s3().get_object(Bucket=self.settings.s3_bucket_name, Key=key)
        data = bytearray()
        for part in response["Body"].iter_chunks(chunk_size=1024 * 1024):
            data.extend(part)
            if len(data) > self.settings.document_max_file_bytes:
                raise DocumentParseError("DOCUMENT_FILE_LIMIT_EXCEEDED", "The document exceeds the configured file limit.")
        return bytes(data)

    async def _transaction(self, connection, tenant_id):
        transaction = connection.transaction()
        await transaction.start()
        await connection.execute("SELECT set_config('app.current_tenant_id', $1, true)", str(tenant_id))
        return transaction

    async def process_once(self) -> dict[str, Any]:
        connection = await asyncpg.connect(self.settings.database_url)
        try:
            claim = await connection.fetchrow(
                "SELECT * FROM claim_document_ingestion_job($1, $2)", self.worker_id,
                self.settings.document_worker_stale_seconds,
            )
            if not claim:
                return {"status": "idle"}
            job = dict(claim)
            try:
                data = await asyncio.to_thread(self._download, job["object_key"], job["file_size_bytes"])
                await self._heartbeat(connection, job, "parsing", 35)
                parsed = await asyncio.wait_for(
                    asyncio.to_thread(
                        parse_document, data, job["file_extension"],
                        max_blocks=self.settings.document_max_blocks,
                        max_block_chars=self.settings.document_max_block_chars,
                        max_docx_entries=self.settings.document_max_docx_entries,
                        max_docx_uncompressed_bytes=self.settings.document_max_docx_uncompressed_bytes,
                        max_pdf_pages=self.settings.document_max_pdf_pages,
                        max_text_chars=self.settings.document_max_text_chars,
                        timeout_seconds=self.settings.document_processing_timeout_seconds,
                    ),
                    timeout=self.settings.document_processing_timeout_seconds + 1,
                )
                chunks = build_hierarchical_chunks(job["document_id"], parsed)
                await self._store(connection, job, parsed, chunks)
                return {"status": "awaiting_review", "job_id": str(job["job_id"]), "chunk_count": len(chunks)}
            except asyncio.TimeoutError:
                await self._fail(connection, job, "DOCUMENT_PROCESSING_TIMEOUT", "Document processing exceeded the time limit.", False)
                return {"status": "failed", "job_id": str(job["job_id"]), "error_code": "DOCUMENT_PROCESSING_TIMEOUT"}
            except DocumentParseError as error:
                await self._fail(connection, job, error.code, str(error), False)
                return {"status": "failed", "job_id": str(job["job_id"]), "error_code": error.code}
            except Exception:
                logger.exception("document_job_failed", extra={"job_id": str(job["job_id"])})
                await self._fail(connection, job, "DOCUMENT_WORKER_ERROR", "The document could not be processed.", True)
                return {"status": "retrying", "job_id": str(job["job_id"])}
        finally:
            await connection.close()

    async def _heartbeat(self, connection, job, stage: str, progress: int) -> None:
        transaction = await self._transaction(connection, job["tenant_id"])
        try:
            await connection.execute(
                "UPDATE document_ingestion_jobs SET stage=$3,progress=$4,heartbeat_at=CURRENT_TIMESTAMP WHERE id=$1 AND lock_token=$2 AND status='processing'",
                job["job_id"], job["lock_token"], stage, progress,
            )
            await transaction.commit()
        except Exception:
            await transaction.rollback()
            raise

    async def _store(self, connection, job, parsed, chunks) -> None:
        transaction = await self._transaction(connection, job["tenant_id"])
        try:
            active = await connection.fetchval(
                "SELECT EXISTS(SELECT 1 FROM document_ingestion_jobs WHERE id=$1 AND status='processing' AND lock_token=$2)",
                job["job_id"], job["lock_token"],
            )
            if not active:
                await transaction.rollback()
                return
            existing = await connection.fetchval(
                "SELECT id FROM document_imports WHERE tenant_id=$1 AND ingestion_job_id=$2", job["tenant_id"], job["job_id"],
            )
            if existing:
                await connection.execute(
                    "UPDATE document_ingestion_jobs SET status='awaiting_review',stage='awaiting_review',progress=70,lock_token=NULL,worker_id=NULL,heartbeat_at=CURRENT_TIMESTAMP WHERE id=$1 AND lock_token=$2",
                    job["job_id"], job["lock_token"],
                )
                await transaction.commit()
                return
            import_id = uuid.uuid4()
            source_identity = "filename:" + hashlib.md5(job["original_filename"].strip().lower().encode("utf-8"), usedforsecurity=False).hexdigest()
            warning_count = sum(chunk.review_status == "warning" for chunk in chunks)
            await connection.execute(
                """INSERT INTO document_imports
                (id,tenant_id,document_id,ingestion_job_id,status,source_format,parser_version,title,source_identity,source_metadata,warnings,valid_chunk_count,warning_chunk_count)
                VALUES ($1,$2,$3,$4,'awaiting_review',$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12)""",
                import_id, job["tenant_id"], job["document_id"], job["job_id"], parsed.source_format,
                PARSER_VERSION, parsed.title[:255], source_identity, json.dumps(parsed.metadata), json.dumps(parsed.warnings),
                len(chunks) - warning_count, warning_count,
            )
            await connection.executemany(
                """INSERT INTO document_import_chunks
                (tenant_id,document_import_id,deterministic_chunk_id,chunk_index,chunk_type,content,content_sha256,page_number,
                 block_index,heading_title,parent_heading,hierarchy_path,source_location,parser_metadata,estimated_tokens,warnings,review_status)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb,$15,$16::jsonb,$17)""",
                [(job["tenant_id"], import_id, chunk.chunk_id, chunk.chunk_index, chunk.chunk_type, chunk.content,
                  chunk.content_sha256, chunk.page_number, chunk.block_index, chunk.heading_title, chunk.parent_heading,
                  json.dumps(chunk.hierarchy_path), json.dumps(chunk.source_location), json.dumps(chunk.parser_metadata),
                  chunk.estimated_tokens, json.dumps(chunk.warnings), chunk.review_status) for chunk in chunks],
            )
            await connection.execute(
                "UPDATE document_ingestion_jobs SET status='awaiting_review',stage='awaiting_review',progress=70,lock_token=NULL,worker_id=NULL,heartbeat_at=CURRENT_TIMESTAMP WHERE id=$1 AND lock_token=$2",
                job["job_id"], job["lock_token"],
            )
            await connection.execute("UPDATE documents SET status='processing',updated_at=CURRENT_TIMESTAMP WHERE id=$1", job["document_id"])
            await transaction.commit()
        except Exception:
            await transaction.rollback()
            raise

    async def _fail(self, connection, job, code: str, message: str, retry: bool) -> None:
        transaction = await self._transaction(connection, job["tenant_id"])
        try:
            attempts = await connection.fetchval("SELECT attempts FROM document_ingestion_jobs WHERE id=$1 AND lock_token=$2", job["job_id"], job["lock_token"])
            if retry and int(attempts or 0) < 5:
                await connection.execute(
                    """UPDATE document_ingestion_jobs SET status='queued',stage='retry_wait',progress=0,
                    available_at=CURRENT_TIMESTAMP+make_interval(secs=>LEAST(300,5*attempts*attempts)),error_code=$3,error_message=$4,
                    lock_token=NULL,worker_id=NULL,heartbeat_at=CURRENT_TIMESTAMP WHERE id=$1 AND lock_token=$2""",
                    job["job_id"], job["lock_token"], code, message,
                )
            else:
                await connection.execute(
                    """UPDATE document_ingestion_jobs SET status='failed',stage='failed',error_code=$3,error_message=$4,
                    completed_at=CURRENT_TIMESTAMP,lock_token=NULL,worker_id=NULL,heartbeat_at=CURRENT_TIMESTAMP WHERE id=$1 AND lock_token=$2""",
                    job["job_id"], job["lock_token"], code, message,
                )
                await connection.execute("UPDATE documents SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=$1", job["document_id"])
            await transaction.commit()
        except Exception:
            await transaction.rollback()
            raise


async def run_document_worker(stop: asyncio.Event):
    settings = get_settings()
    worker = DocumentWorker(settings)
    while not stop.is_set():
        try:
            result = await worker.process_once()
            if result["status"] == "idle":
                await asyncio.wait_for(stop.wait(), timeout=settings.document_worker_poll_seconds)
        except TimeoutError:
            pass
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("document_worker_loop_failed")
            with suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=settings.document_worker_poll_seconds)
