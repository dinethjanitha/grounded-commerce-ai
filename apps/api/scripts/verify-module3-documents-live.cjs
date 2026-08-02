const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');
const bcrypt = require('bcryptjs');
const { S3Client, HeadBucketCommand, CreateBucketCommand, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
const { app } = require('../dist/app.js');
const { closeDbClient } = require('@ai-saas/shared');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
for (const name of ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'S3_BUCKET_NAME', 'RAG_INTERNAL_API_KEY']) if (!process.env[name]) throw new Error(`${name} is required.`);

const s3 = new S3Client({ region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined,
  forcePathStyle: Boolean(process.env.S3_ENDPOINT), credentials: process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
    ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } : undefined });
const bucket = process.env.S3_BUCKET_NAME;
const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 2 });
const appSqlA = postgres(process.env.DATABASE_URL, { max: 1 });
const appSqlB = postgres(process.env.DATABASE_URL, { max: 1 });
const suffix = crypto.randomBytes(6).toString('hex');
const password = 'Document-live-password-123';
const tenantIds = [];
let server; let baseUrl;

async function responseBody(response) { const value = await response.text(); return value ? JSON.parse(value) : null; }
async function request(method, route, token, value) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (value !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${route}`, { method, headers, body: value === undefined ? undefined : JSON.stringify(value) });
  return { response, body: await responseBody(response) };
}
async function register(label) {
  const result = await request('POST', '/api/v1/auth/register', null, { company_name: `Documents ${label}`, domain: `documents-${label}-${suffix}.test`, vertical: 'services', full_name: `${label} Owner`, email: `${label}-${suffix}@example.test`, password });
  assert.equal(result.response.status, 201, JSON.stringify(result.body)); tenantIds.push(result.body.tenant.id); return result.body;
}
async function upload(token, filename, content) {
  const data = Buffer.from(content, 'utf8'); const checksum = crypto.createHash('sha256').update(data).digest('hex');
  const init = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename, mime_type: 'text/markdown', size_bytes: data.length, checksum_sha256: checksum, import_kind: 'document' });
  assert.equal(init.response.status, 201, JSON.stringify(init.body)); assert.ok(init.body.upload_url); assert.equal('object_key' in init.body.document, false);
  const put = await fetch(init.body.upload_url, { method: 'PUT', headers: { 'Content-Type': 'text/markdown', 'Content-Length': String(data.length) }, body: data });
  assert.ok(put.ok, `Presigned document upload failed with ${put.status}.`);
  const completed = await request('POST', '/api/v1/tenant/documents/upload-complete', token, { document_id: init.body.document.id });
  assert.equal(completed.response.status, 200, JSON.stringify(completed.body)); return init.body.document.id;
}
async function runWorker() {
  const response = await fetch('http://127.0.0.1:8000/v1/document-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } });
  assert.equal(response.status, 200, `Document worker endpoint returned ${response.status}.`);
}
async function processDocument(token, documentId) {
  await runWorker();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const list = await request('GET', '/api/v1/tenant/document-imports', token); assert.equal(list.response.status, 200);
    const found = list.body.imports.find((item) => item.id && item.document_id === documentId);
    if (found) return found.id;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Document ingestion did not reach review.');
}
async function verifyLeaseRetry(tenantId, token) {
  const documentId = crypto.randomUUID(); const jobId = crypto.randomUUID();
  await adminSql`INSERT INTO documents (id,tenant_id,title,source_type,status,original_filename,file_extension,mime_type,object_key,file_size_bytes,checksum_sha256,import_kind)
    VALUES (${documentId},${tenantId},'missing.md','upload','ready','missing.md','md','text/markdown',${`tenants/${tenantId}/documents/missing-${suffix}.md`},10,${'c'.repeat(64)},'document')`;
  await adminSql`INSERT INTO document_ingestion_jobs (id,tenant_id,document_id,status,stage,attempts,started_at,locked_at,heartbeat_at)
    VALUES (${jobId},${tenantId},${documentId},'processing','parsing',0,CURRENT_TIMESTAMP-INTERVAL '10 minutes',CURRENT_TIMESTAMP-INTERVAL '10 minutes',CURRENT_TIMESTAMP-INTERVAL '10 minutes')`;
  const claims = await Promise.all([appSqlA`SELECT * FROM claim_document_ingestion_job(${'docs-a'},${30})`, appSqlB`SELECT * FROM claim_document_ingestion_job(${'docs-b'},${30})`]);
  assert.ok(claims[0].length + claims[1].length <= 1, 'Two workers claimed the same stale document job.');
  for (let attempt = 0; attempt < 20; attempt += 1) { const [claimed] = await adminSql`SELECT attempts FROM document_ingestion_jobs WHERE id=${jobId}`; if (Number(claimed.attempts) >= 1) break; await new Promise((resolve) => setTimeout(resolve, 100)); }
  await adminSql`UPDATE document_ingestion_jobs SET status='queued',stage='queued',attempts=4,available_at=CURRENT_TIMESTAMP,lock_token=NULL,worker_id=NULL WHERE id=${jobId}`;
  await runWorker();
  let terminal;
  for (let attempt = 0; attempt < 30; attempt += 1) { [terminal] = await adminSql`SELECT status,stage,attempts,error_code FROM document_ingestion_jobs WHERE id=${jobId}`; if (terminal.status === 'failed') break; await new Promise((resolve) => setTimeout(resolve, 100)); }
  assert.equal(terminal.status, 'failed'); assert.equal(Number(terminal.attempts), 5); assert.equal(terminal.error_code, 'DOCUMENT_WORKER_ERROR');
  const retry = await request('POST', `/api/v1/tenant/document-import-jobs/${jobId}/retry`, token);
  assert.equal(retry.response.status, 200, JSON.stringify(retry.body)); assert.equal(retry.body.job.status, 'queued'); assert.equal(Number(retry.body.job.attempts), 0);
  const cancelled = await request('POST', `/api/v1/tenant/document-import-jobs/${jobId}/cancel`, token); assert.equal(cancelled.response.status, 200); assert.equal(cancelled.body.job.status, 'cancelled');
  const repeated = await request('POST', `/api/v1/tenant/document-import-jobs/${jobId}/cancel`, token); assert.equal(repeated.response.status, 200); assert.equal(repeated.body.job.status, 'cancelled');
}
async function cleanupObjects(tenantId) { const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `tenants/${tenantId}/` })); if (listed.Contents?.length) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: listed.Contents.map((item) => ({ Key: item.Key })) } })); }

async function verify() {
  try {
    try { await s3.send(new HeadBucketCommand({ Bucket: bucket })); } catch { await s3.send(new CreateBucketCommand({ Bucket: bucket })); }
    server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); }); baseUrl = `http://127.0.0.1:${server.address().port}`;
    const owner = await register('owner'); const other = await register('other');
    await verifyLeaseRetry(owner.tenant.id, owner.access_token);
    const viewerEmail = `document-viewer-${suffix}@example.test`; const viewerHash = await bcrypt.hash(password, 10);
    await adminSql`INSERT INTO users (tenant_id,email,password_hash,full_name,role,email_verified_at) VALUES (${owner.tenant.id},${viewerEmail},${viewerHash},'Document Viewer','viewer',CURRENT_TIMESTAMP)`;
    const viewer = await request('POST', '/api/v1/auth/login', null, { email: viewerEmail, password }); assert.equal(viewer.response.status, 200);

    const firstDocument = await upload(owner.access_token, 'returns-policy.md', '# Returns policy\n\n## Eligibility\n\nReturns are accepted within fourteen days of delivery.\n\n<script>\n');
    const firstImport = await processDocument(owner.access_token, firstDocument);
    const preview = await request('GET', `/api/v1/tenant/document-imports/${firstImport}`, owner.access_token); assert.equal(preview.response.status, 200);
    assert.ok(preview.body.chunks.length >= 1); assert.deepEqual(preview.body.chunks[0].hierarchy_path, ['Returns policy', 'Eligibility']);
    assert.equal('object_key' in preview.body.import, false); assert.equal('source_data' in preview.body.chunks[0], false);
    const crossTenant = await request('GET', `/api/v1/tenant/document-imports/${firstImport}`, other.access_token); assert.notEqual(crossTenant.response.status, 200);
    const forbidden = await request('PATCH', `/api/v1/tenant/document-imports/${firstImport}/chunks/${preview.body.chunks[0].id}`, viewer.body.access_token, { content: 'Forbidden viewer correction.' });
    assert.equal(forbidden.response.status, 403, 'A viewer corrected document content.');
    const correction = await request('PATCH', `/api/v1/tenant/document-imports/${firstImport}/chunks/${preview.body.chunks[0].id}`, owner.access_token, { content: 'Returns are accepted within fifteen days of delivery.' });
    assert.equal(correction.response.status, 200, JSON.stringify(correction.body));
    const metadata = await request('PATCH', `/api/v1/tenant/document-imports/${firstImport}/metadata`, owner.access_token, { title: 'Returns policy', knowledge_kind: 'policy', tags: ['returns'] });
    assert.equal(metadata.response.status, 200);
    const confirmed = await request('POST', `/api/v1/tenant/document-imports/${firstImport}/confirm`, owner.access_token); assert.equal(confirmed.response.status, 200, JSON.stringify(confirmed.body)); assert.equal(confirmed.body.created, true);
    const repeated = await request('POST', `/api/v1/tenant/document-imports/${firstImport}/confirm`, owner.access_token); assert.equal(repeated.body.idempotent, true);
    const publish = await request('POST', `/api/v1/tenant/knowledge/${confirmed.body.knowledge_item_id}/publish`, owner.access_token); assert.equal(publish.response.status, 200);

    const secondDocument = await upload(owner.access_token, 'returns-policy.md', '# Returns policy\n\n## Eligibility\n\nReturns are now accepted within thirty days of delivery.');
    const secondImport = await processDocument(owner.access_token, secondDocument);
    await request('PATCH', `/api/v1/tenant/document-imports/${secondImport}/metadata`, owner.access_token, { title: 'Returns policy', knowledge_kind: 'policy' });
    const revised = await request('POST', `/api/v1/tenant/document-imports/${secondImport}/confirm`, owner.access_token); assert.equal(revised.response.status, 200, JSON.stringify(revised.body)); assert.equal(revised.body.revised, true);
    assert.equal(revised.body.knowledge_item_id, confirmed.body.knowledge_item_id);
    const [knowledge] = await adminSql`SELECT current_version,published_version,status FROM knowledge_items WHERE id=${confirmed.body.knowledge_item_id}`;
    assert.equal(Number(knowledge.current_version), 2); assert.equal(Number(knowledge.published_version), 1); assert.equal(knowledge.status, 'draft');
    console.log('Module 3.5 live document upload, hierarchical review, tenant authorization, retry, idempotency, and revision preservation passed.');
  } finally {
    for (const tenantId of tenantIds) await cleanupObjects(tenantId).catch(() => undefined);
    if (tenantIds.length) await adminSql.begin(async (sql) => { await sql`SELECT set_config('app.security_record_maintenance','on',true)`; await sql`DELETE FROM tenants WHERE id=ANY(${tenantIds}::uuid[])`; }).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([adminSql.end(), appSqlA.end(), appSqlB.end(), closeDbClient(), closeRateLimiterRedis()]);
  }
}
verify().catch((error) => { console.error('Module 3.5 live acceptance failed:', error.message); process.exitCode = 1; });
