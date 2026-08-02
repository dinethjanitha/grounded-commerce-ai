import asyncio
import json
import re
import socket
import uuid
from contextlib import suppress
from typing import Any

import asyncpg
import boto3
from botocore.config import Config

from .catalog import decode_csv
from .faq import FaqError, parse_faq
from .config import Settings, get_settings
from .observability import logger

_Q_MARKER = re.compile(r"(?im)^\s*(?:q|question)\s*[:.)]")


def _detect_source_format(file_extension: str, data: bytes) -> str:
    if file_extension == "csv":
        return "csv"
    text, _ = decode_csv(data)
    if _Q_MARKER.search(text):
        return "qa_text"
    return "headings"


class FaqWorker:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self.worker_id = f"{socket.gethostname()}:{uuid.uuid4().hex[:12]}"

    def _s3(self):
        access = self.settings.s3_access_key_id.get_secret_value() if self.settings.s3_access_key_id else None
        secret = self.settings.s3_secret_access_key.get_secret_value() if self.settings.s3_secret_access_key else None
        return boto3.client("s3", endpoint_url=self.settings.s3_endpoint, region_name=self.settings.s3_region,
                            aws_access_key_id=access, aws_secret_access_key=secret,
                            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))

    def _download(self, key: str, declared_size: int) -> bytes:
        if declared_size > self.settings.faq_max_file_bytes:
            raise FaqError("FAQ_FILE_LIMIT_EXCEEDED", "The FAQ source exceeds the configured file limit.")
        response = self._s3().get_object(Bucket=self.settings.s3_bucket_name, Key=key)
        data = bytearray()
        for chunk in response["Body"].iter_chunks(chunk_size=1024 * 1024):
            data.extend(chunk)
            if len(data) > self.settings.faq_max_file_bytes:
                raise FaqError("FAQ_FILE_LIMIT_EXCEEDED", "The FAQ source exceeds the configured file limit.")
        return bytes(data)

    async def process_once(self) -> dict[str, Any]:
        connection = await asyncpg.connect(self.settings.database_url)
        try:
            claim = await connection.fetchrow("SELECT * FROM claim_faq_ingestion_job($1, $2)", self.worker_id, self.settings.faq_worker_stale_seconds)
            if not claim:
                return {"status": "idle"}
            job = dict(claim)
            try:
                data = await asyncio.to_thread(self._download, job["object_key"], job["file_size_bytes"])
                source_format = _detect_source_format(job["file_extension"], data)
                result = parse_faq(data, source_format, self.settings.faq_max_pairs, self.settings.faq_max_cell_chars)
                await self._store(connection, job, result)
                return {"status": "awaiting_review", "job_id": str(job["job_id"]), "pair_count": len(result.pairs)}
            except FaqError as error:
                await self._fail(connection, job, error.code, str(error), retry=False)
                return {"status": "failed", "job_id": str(job["job_id"]), "error_code": error.code}
            except Exception:
                logger.exception("faq_job_failed", extra={"job_id": str(job["job_id"])})
                await self._fail(connection, job, "FAQ_WORKER_ERROR", "The FAQ source could not be processed.", retry=True)
                return {"status": "retrying", "job_id": str(job["job_id"])}
        finally:
            await connection.close()

    async def _tenant_transaction(self, connection, tenant_id):
        transaction = connection.transaction()
        await transaction.start()
        await connection.execute("SELECT set_config('app.current_tenant_id', $1, true)", str(tenant_id))
        return transaction

    async def _store(self, connection, job, result):
        transaction = await self._tenant_transaction(connection, job["tenant_id"])
        try:
            active = await connection.fetchval(
                "SELECT EXISTS(SELECT 1 FROM document_ingestion_jobs WHERE id=$1 AND status='processing' AND lock_token=$2)",
                job["job_id"], job["lock_token"],
            )
            if not active:
                await transaction.rollback()
                return
            existing = await connection.fetchval(
                "SELECT id FROM faq_imports WHERE tenant_id=$1 AND ingestion_job_id=$2",
                job["tenant_id"], job["job_id"],
            )
            if existing:
                await connection.execute(
                    """UPDATE document_ingestion_jobs SET status='awaiting_review', stage='awaiting_review', progress=70,
                       heartbeat_at=CURRENT_TIMESTAMP, lock_token=NULL, worker_id=NULL
                       WHERE id=$1 AND lock_token=$2""", job["job_id"], job["lock_token"])
                await transaction.commit()
                return
            counts = result.counts
            import_id = uuid.uuid4()
            await connection.execute(
                """INSERT INTO faq_imports
                (id, tenant_id, document_id, ingestion_job_id, status, source_format, encoding, delimiter, quote_character,
                 newline_style, headers, column_mapping, mapping_confidence, unmapped_columns, ambiguous_columns,
                 valid_pair_count, warning_pair_count, invalid_pair_count, warnings)
                VALUES ($1,$2,$3,$4,'awaiting_review',$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,$15,$16,$17,$18::jsonb)""",
                import_id, job["tenant_id"], job["document_id"], job["job_id"], result.source_format, result.encoding,
                result.delimiter, result.quote_character, result.newline_style, json.dumps(result.headers),
                json.dumps(result.column_mapping), json.dumps(result.mapping_confidence), json.dumps(result.unmapped_columns),
                json.dumps(result.ambiguous_columns), counts["valid"], counts["warning"], counts["rejected"], json.dumps(result.warnings),
            )
            await connection.executemany(
                """INSERT INTO faq_import_pairs
                (tenant_id, faq_import_id, source_pair_number, source_identity, source_data, normalized_data,
                 safe_preview, validation_status, errors, warnings, duplicate_of, conflict_with, confidence)
                VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9::jsonb,$10::jsonb,$11,$12,$13)""",
                [(job["tenant_id"], import_id, pair["source_pair_number"], pair["source_identity"], json.dumps(pair["source_data"]),
                  json.dumps(pair["normalized_data"]), json.dumps(pair["safe_preview"]), pair["validation_status"],
                  json.dumps(pair["errors"]), json.dumps(pair["warnings"]), pair["duplicate_of"], pair["conflict_with"], pair["confidence"]) for pair in result.pairs],
            )
            await connection.execute(
                """UPDATE document_ingestion_jobs SET status='awaiting_review', stage='awaiting_review', progress=70,
                   heartbeat_at=CURRENT_TIMESTAMP, lock_token=NULL, worker_id=NULL WHERE id=$1 AND lock_token=$2""",
                job["job_id"], job["lock_token"],
            )
            await connection.execute("UPDATE documents SET status='processing', updated_at=CURRENT_TIMESTAMP WHERE id=$1", job["document_id"])
            await transaction.commit()
        except Exception:
            await transaction.rollback()
            raise

    async def _fail(self, connection, job, code: str, message: str, retry: bool):
        transaction = await self._tenant_transaction(connection, job["tenant_id"])
        try:
            attempts = await connection.fetchval(
                "SELECT attempts FROM document_ingestion_jobs WHERE id=$1 AND lock_token=$2",
                job["job_id"], job["lock_token"],
            )
            if retry and int(attempts or 0) < 5:
                await connection.execute(
                    """UPDATE document_ingestion_jobs SET status='queued', stage='retry_wait', progress=0,
                       available_at=CURRENT_TIMESTAMP + make_interval(secs => LEAST(300, 5 * attempts * attempts)),
                       error_code=$3, error_message=$4, lock_token=NULL, worker_id=NULL, heartbeat_at=CURRENT_TIMESTAMP
                       WHERE id=$1 AND lock_token=$2""", job["job_id"], job["lock_token"], code, message)
            else:
                await connection.execute(
                    """UPDATE document_ingestion_jobs SET status='failed', stage='failed', error_code=$3,
                       error_message=$4, completed_at=CURRENT_TIMESTAMP, lock_token=NULL, worker_id=NULL,
                       heartbeat_at=CURRENT_TIMESTAMP WHERE id=$1 AND lock_token=$2""",
                    job["job_id"], job["lock_token"], code, message)
                await connection.execute("UPDATE documents SET status='failed', updated_at=CURRENT_TIMESTAMP WHERE id=$1", job["document_id"])
            await transaction.commit()
        except Exception:
            await transaction.rollback()
            raise


async def run_faq_worker(stop: asyncio.Event):
    settings = get_settings()
    worker = FaqWorker(settings)
    while not stop.is_set():
        try:
            result = await worker.process_once()
            if result["status"] == "idle":
                await asyncio.wait_for(stop.wait(), timeout=settings.faq_worker_poll_seconds)
        except TimeoutError:
            pass
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("faq_worker_loop_failed")
            with suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=settings.faq_worker_poll_seconds)
