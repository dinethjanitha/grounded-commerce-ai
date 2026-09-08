import crypto from 'node:crypto';
import path from 'node:path';
import { withTenantContext } from '@ai-saas/shared';
import { createUploadUrl, headObject, readObject } from './storage.service.js';
import type { DocumentUploadInitDto } from '@ai-saas/shared';

const formats: Record<string, { mime: string[]; signature: (b: Buffer) => boolean }> = {
  pdf: { mime: ['application/pdf'], signature: (b) => b.subarray(0, 5).toString() === '%PDF-' },
  docx: { mime: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'], signature: (b) => b.subarray(0, 2).toString() === 'PK' },
  csv: { mime: ['text/csv', 'application/csv', 'text/plain'], signature: (b) => !b.includes(0) },
  txt: { mime: ['text/plain'], signature: (b) => !b.includes(0) },
  md: { mime: ['text/markdown', 'text/plain'], signature: (b) => !b.includes(0) },
};

function extension(filename: string) { return path.extname(filename).slice(1).toLowerCase(); }
function assertFormat(input: DocumentUploadInitDto) {
  const ext = extension(input.filename);
  const format = formats[ext];
  if (!format || !format.mime.includes(input.mime_type)) throw new Error('Unsupported file format or MIME type.');
  if (input.import_kind === 'catalog' && ext !== 'csv') throw new Error('Catalog imports require a CSV file.');
  if (input.import_kind === 'faq' && !['csv', 'txt', 'md'].includes(ext)) throw new Error('FAQ imports require CSV, TXT, or Markdown.');
  if (input.import_kind === 'document' && !['pdf', 'docx', 'txt', 'md'].includes(ext)) throw new Error('Document imports require PDF, DOCX, TXT, or Markdown.');
  return ext;
}
function objectSignature(ext: string, mime: string, data: Buffer) {
  const format = formats[ext];
  if (!format || !format.mime.includes(mime) || !format.signature(data)) throw new Error('Uploaded file signature is invalid.');
}

export class DocumentService {
  static async initiate(tenantId: string, input: DocumentUploadInitDto) {
    const ext = assertFormat(input);
    return withTenantContext(tenantId, async (sql: any) => {
      let [existing] = await sql`SELECT id, title, original_filename, mime_type, file_extension, status,
        file_size_bytes, checksum_sha256, object_key, import_kind, created_at
        FROM documents WHERE tenant_id = ${tenantId} AND checksum_sha256 = ${input.checksum_sha256} FOR UPDATE`;
      if (existing) {
        if (existing.import_kind !== input.import_kind) {
          const resumable = existing.status === 'uploading'
            && existing.file_extension === ext
            && Number(existing.file_size_bytes) === input.size_bytes;
          if (!resumable) throw new Error('This file is already registered as a different import type.');
          [existing] = await sql`UPDATE documents SET title=${input.filename},original_filename=${input.filename},
            mime_type=${input.mime_type},import_kind=${input.import_kind},updated_at=CURRENT_TIMESTAMP
            WHERE id=${existing.id} RETURNING id,title,original_filename,mime_type,file_extension,status,
              file_size_bytes,checksum_sha256,object_key,import_kind,created_at`;
        }
        const document = {
          id: existing.id,
          title: existing.title,
          original_filename: existing.original_filename,
          mime_type: existing.mime_type,
          file_extension: existing.file_extension,
          file_size_bytes: existing.file_size_bytes,
          checksum_sha256: existing.checksum_sha256,
          import_kind: existing.import_kind,
          status: existing.status,
          created_at: existing.created_at,
        };
        const uploadUrl = existing.status === 'uploading'
          ? await createUploadUrl(existing.object_key, existing.mime_type, Number(existing.file_size_bytes))
          : null;
        return { idempotent: true, document, upload_url: uploadUrl };
      }
      const [quota] = await sql`SELECT p.max_documents, p.storage_bytes,
        (SELECT COUNT(*) FROM documents d WHERE d.tenant_id=${tenantId})::int AS current_documents,
        (SELECT COALESCE(SUM(d.file_size_bytes),0) FROM documents d WHERE d.tenant_id=${tenantId})::bigint AS current_storage_bytes
        FROM tenants t LEFT JOIN LATERAL (SELECT plan_tier FROM tenant_subscriptions WHERE tenant_id=t.id AND status IN ('trialing','active') ORDER BY created_at DESC LIMIT 1) s ON TRUE JOIN plan_entitlements p ON p.plan_tier=COALESCE(s.plan_tier,t.plan_tier) WHERE t.id=${tenantId} FOR UPDATE OF t`;
      if (!quota || Number(quota.current_documents) >= Number(quota.max_documents)) throw new Error('Document limit reached for this plan.');
      if (Number(quota.current_storage_bytes) + input.size_bytes > Number(quota.storage_bytes)) throw new Error('Storage limit reached for this plan.');
      const id = crypto.randomUUID();
      const key = `tenants/${tenantId}/documents/${id}.${ext}`;
      const [document] = await sql`INSERT INTO documents (id, tenant_id, title, original_filename, source_type, mime_type, file_extension, s3_file_path, object_key, file_size_bytes, checksum_sha256, import_kind, status, metadata) VALUES (${id},${tenantId},${input.filename},${input.filename},'upload',${input.mime_type},${ext},${key},${key},${input.size_bytes},${input.checksum_sha256},${input.import_kind},'uploading',${sql.json({ expected_checksum: input.checksum_sha256 })}) RETURNING id, tenant_id, title, original_filename, mime_type, file_extension, file_size_bytes, checksum_sha256, import_kind, status, created_at`;
      return { idempotent: false, document, upload_url: await createUploadUrl(key, input.mime_type, input.size_bytes) };
    });
  }

  static async complete(tenantId: string, documentId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [document] = await sql`SELECT * FROM documents WHERE tenant_id=${tenantId} AND id=${documentId} FOR UPDATE`;
      if (!document) throw new Error('Document was not found.');
      if (document.status === 'ready' || document.status === 'processing') return { document, job: (await sql`SELECT * FROM document_ingestion_jobs WHERE document_id=${documentId} ORDER BY created_at DESC LIMIT 1`)[0] };
      const head = await headObject(document.object_key);
      if (Number(head.ContentLength || 0) !== Number(document.file_size_bytes)) throw new Error('Uploaded object size does not match the declared size.');
      const data = await readObject(document.object_key);
      objectSignature(document.file_extension, document.mime_type, data);
      const checksum = crypto.createHash('sha256').update(data).digest('hex');
      if (checksum !== document.checksum_sha256) throw new Error('Uploaded object checksum does not match.');
      const [updated] = await sql`UPDATE documents SET status='ready', checksum_sha256=${checksum}, updated_at=CURRENT_TIMESTAMP WHERE id=${documentId} RETURNING id, tenant_id, title, original_filename, mime_type, file_extension, file_size_bytes, checksum_sha256, status, created_at, updated_at`;
      const [job] = await sql`INSERT INTO document_ingestion_jobs (tenant_id, document_id, status, stage, progress) VALUES (${tenantId},${documentId},'queued','queued',0) ON CONFLICT DO NOTHING RETURNING *`;
      return { document: updated, job: job || (await sql`SELECT * FROM document_ingestion_jobs WHERE document_id=${documentId} ORDER BY created_at DESC LIMIT 1`)[0] };
    });
  }
}
