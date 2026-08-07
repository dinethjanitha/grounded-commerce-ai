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
const s3 = new S3Client({ region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: Boolean(process.env.S3_ENDPOINT), credentials: process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } : undefined });
const bucket = process.env.S3_BUCKET_NAME; const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 2 }); const suffix = crypto.randomBytes(6).toString('hex');
const tenantIds = []; let server; let baseUrl; let viewerToken;
async function json(response) { const text = await response.text(); return text ? JSON.parse(text) : null; }
async function request(method, route, token, value) { const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (value !== undefined) headers['Content-Type'] = 'application/json'; const response = await fetch(`${baseUrl}${route}`, { method, headers, body: value === undefined ? undefined : JSON.stringify(value) }); return { response, body: await json(response) }; }
async function register(label) { const result = await request('POST', '/api/v1/auth/register', null, { company_name: `FAQ ${label}`, domain: `faq-${label}-${suffix}.test`, vertical: 'ecommerce', full_name: `${label} Owner`, email: `${label}-${suffix}@example.test`, password: 'Faq-live-password-123' }); assert.equal(result.response.status, 201, JSON.stringify(result.body)); tenantIds.push(result.body.tenant.id); if (label === 'owner') await verifyWorkerRetry(result.body.tenant.id); return result.body; }
async function upload(token, filename, text) { const data = Buffer.from(text); const checksum = crypto.createHash('sha256').update(data).digest('hex'); const init = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename, mime_type: filename.endsWith('.csv') ? 'text/csv' : 'text/plain', size_bytes: data.length, checksum_sha256: checksum, import_kind: 'faq' }); assert.equal(init.response.status, 201, JSON.stringify(init.body)); assert.ok(init.body.upload_url); assert.equal('object_key' in init.body.document, false); const put = await fetch(init.body.upload_url, { method: 'PUT', headers: { 'Content-Type': filename.endsWith('.csv') ? 'text/csv' : 'text/plain', 'Content-Length': String(data.length) }, body: data }); assert.ok(put.ok); const complete = await request('POST', '/api/v1/tenant/documents/upload-complete', token, { document_id: init.body.document.id }); assert.equal(complete.response.status, 200, JSON.stringify(complete.body)); return init.body.document.id; }
async function verifyIncompleteUploadReclassification(token) {
  const data = Buffer.from('Q: Can this incomplete upload resume?\nA: Yes.\n');
  const checksum = crypto.createHash('sha256').update(data).digest('hex');
  const initial = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename: 'resume-as-faq.txt', mime_type: 'text/plain', size_bytes: data.length, checksum_sha256: checksum, import_kind: 'document' });
  assert.equal(initial.response.status, 201, JSON.stringify(initial.body));
  const resumed = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename: 'resume-as-faq.txt', mime_type: 'text/plain', size_bytes: data.length, checksum_sha256: checksum, import_kind: 'faq' });
  assert.equal(resumed.response.status, 201, JSON.stringify(resumed.body)); assert.equal(resumed.body.idempotent, true);
  assert.equal(resumed.body.document.id, initial.body.document.id); assert.equal(resumed.body.document.import_kind, 'faq'); assert.ok(resumed.body.upload_url);
  const put = await fetch(resumed.body.upload_url, { method: 'PUT', headers: { 'Content-Type': 'text/plain', 'Content-Length': String(data.length) }, body: data }); assert.ok(put.ok);
  const completed = await request('POST', '/api/v1/tenant/documents/upload-complete', token, { document_id: resumed.body.document.id }); assert.equal(completed.response.status, 200, JSON.stringify(completed.body));
  const blocked = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename: 'resume-as-faq.txt', mime_type: 'text/plain', size_bytes: data.length, checksum_sha256: checksum, import_kind: 'document' });
  assert.equal(blocked.response.status, 400); assert.equal(blocked.body.error, 'This file is already registered as a different import type.');
}
async function processFaq(token, documentId) { for (let i = 0; i < 40; i++) { await fetch('http://127.0.0.1:8000/v1/faq-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } }); const list = await request('GET', '/api/v1/tenant/faq-imports', token); const found = list.body?.imports?.find((item) => item.id); if (found) { const [row] = await adminSql`SELECT document_id,tenant_id FROM faq_imports WHERE id=${found.id}`; if (row?.document_id === documentId) { const preview = await request('GET', `/api/v1/tenant/faq-imports/${found.id}`, token); const first = preview.body.pairs[0]; await verifyViewerRejected(row.tenant_id, found.id, first.id); const correction = await request('PATCH', `/api/v1/tenant/faq-imports/${found.id}/pairs/${first.id}`, token, { values: { category: 'Operations' } }); assert.equal(correction.response.status, 200, JSON.stringify(correction.body)); return found.id; } } await new Promise((resolve) => setTimeout(resolve, 250)); } throw new Error('FAQ ingestion did not reach review.'); }
async function verifyViewerRejected(tenantId, importId, pairId) {
  if (!viewerToken) {
    const email = `viewer-${suffix}@example.test`; const password = 'Faq-live-password-123'; const hash = await bcrypt.hash(password, 10);
    await adminSql`INSERT INTO users (tenant_id,email,password_hash,full_name,role,email_verified_at) VALUES (${tenantId},${email},${hash},'FAQ Viewer','viewer',CURRENT_TIMESTAMP)`;
    const login = await request('POST', '/api/v1/auth/login', null, { email, password }); assert.equal(login.response.status, 200); viewerToken = login.body.access_token;
  }
  const forbidden = await request('PATCH', `/api/v1/tenant/faq-imports/${importId}/pairs/${pairId}/decision`, viewerToken, { decision: 'exclude' });
  assert.equal(forbidden.response.status, 403, 'A viewer changed an FAQ review decision.');
}
async function verifyWorkerRetry(tenantId) {
  const documentId = crypto.randomUUID(); const jobId = crypto.randomUUID(); const key = `tenants/${tenantId}/documents/missing-faq-${suffix}.txt`;
  await adminSql`INSERT INTO documents (id,tenant_id,title,source_type,status,original_filename,file_extension,mime_type,object_key,file_size_bytes,checksum_sha256,import_kind) VALUES (${documentId},${tenantId},'missing FAQ','upload','ready','missing.txt','txt','text/plain',${key},10,${'b'.repeat(64)},'faq')`;
  await adminSql`INSERT INTO document_ingestion_jobs (id,tenant_id,document_id,status,stage,attempts) VALUES (${jobId},${tenantId},${documentId},'queued','queued',0)`;
  await fetch('http://127.0.0.1:8000/v1/faq-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } });
  let retried = false;
  for (let i = 0; i < 20; i++) { const [job] = await adminSql`SELECT status,stage,attempts,error_code FROM document_ingestion_jobs WHERE id=${jobId}`; if (job.stage === 'retry_wait') { retried = true; assert.equal(job.status, 'queued'); assert.equal(Number(job.attempts), 1); break; } await new Promise((resolve) => setTimeout(resolve, 100)); }
  assert.equal(retried, true, 'FAQ transient failure was not scheduled for retry.');
  await adminSql`UPDATE document_ingestion_jobs SET status='queued',stage='queued',attempts=4,available_at=CURRENT_TIMESTAMP,lock_token=NULL,worker_id=NULL WHERE id=${jobId}`;
  await fetch('http://127.0.0.1:8000/v1/faq-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } });
  let terminal = false;
  for (let i = 0; i < 20; i++) { const [job] = await adminSql`SELECT status,stage,attempts,error_code FROM document_ingestion_jobs WHERE id=${jobId}`; if (job.stage === 'failed') { terminal = true; assert.equal(job.status, 'failed'); assert.equal(Number(job.attempts), 5); assert.equal(job.error_code, 'FAQ_WORKER_ERROR'); break; } await new Promise((resolve) => setTimeout(resolve, 100)); }
  assert.equal(terminal, true, 'FAQ transient failure did not become terminal at the attempt limit.');
}
async function verifyBulkPublishing(owner, other, importId, itemId) {
  const otherItem = await request('POST', '/api/v1/tenant/knowledge', other.access_token, {
    kind: 'faq', title: 'Other tenant FAQ', content: 'This item must remain hidden.', language: 'en', tags: [], structured_data: {},
  });
  assert.equal(otherItem.response.status, 201, JSON.stringify(otherItem.body));
  const missingId = crypto.randomUUID();
  const bulk = await request('POST', '/api/v1/tenant/knowledge/bulk-publish', owner.access_token, {
    item_ids: [itemId, missingId, otherItem.body.item.id],
  });
  assert.equal(bulk.response.status, 200, JSON.stringify(bulk.body));
  assert.equal(bulk.body.published, 1); assert.equal(bulk.body.failed, 2);
  assert.equal(bulk.body.results.find((result) => result.item_id === missingId)?.error, 'NOT_FOUND');
  assert.equal(bulk.body.results.find((result) => result.item_id === otherItem.body.item.id)?.error, 'NOT_FOUND');
  const repeated = await request('POST', '/api/v1/tenant/knowledge/bulk-publish', owner.access_token, { item_ids: [itemId] });
  assert.equal(repeated.response.status, 200, JSON.stringify(repeated.body)); assert.equal(repeated.body.already_published, 1);
  const viewerBulk = await request('POST', '/api/v1/tenant/knowledge/bulk-publish', viewerToken, { item_ids: [itemId] });
  assert.equal(viewerBulk.response.status, 403, 'A viewer bulk-published knowledge.');
  const viewerImport = await request('POST', `/api/v1/tenant/faq-imports/${importId}/publish`, viewerToken);
  assert.equal(viewerImport.response.status, 403, 'A viewer published an FAQ import.');
}
async function cleanupObjects(tenantId) { const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `tenants/${tenantId}/` })); if (listed.Contents?.length) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: listed.Contents.map((object) => ({ Key: object.Key })) } })); }
async function verify() { try { try { await s3.send(new HeadBucketCommand({ Bucket: bucket })); } catch { await s3.send(new CreateBucketCommand({ Bucket: bucket })); } server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); }); baseUrl = `http://127.0.0.1:${server.address().port}`; const owner = await register('owner'); const other = await register('other'); await verifyIncompleteUploadReclassification(owner.access_token); const faqText = 'Q: What are your opening hours?\nA: We are open from 9 to 5.\n\nQ: What are your opening hours?\nA: We are open 24/7.\n'; const documentId = await upload(owner.access_token, 'hours.txt', faqText); const importId = await processFaq(owner.access_token, documentId); const preview = await request('GET', `/api/v1/tenant/faq-imports/${importId}`, owner.access_token); assert.equal(preview.response.status, 200); assert.equal(preview.body.pairs.length, 2); assert.equal(preview.body.pairs[1].conflict_with, 1); assert.equal('source_data' in preview.body.pairs[0], false); const isolated = await request('GET', `/api/v1/tenant/faq-imports/${importId}`, other.access_token); assert.notEqual(isolated.response.status, 200); await request('PATCH', `/api/v1/tenant/faq-imports/${importId}/pairs/${preview.body.pairs[1].id}/decision`, owner.access_token, { decision: 'exclude' }); const confirm = await request('POST', `/api/v1/tenant/faq-imports/${importId}/confirm`, owner.access_token); assert.equal(confirm.response.status, 200, JSON.stringify(confirm.body)); assert.equal(confirm.body.created, 1); const repeated = await request('POST', `/api/v1/tenant/faq-imports/${importId}/confirm`, owner.access_token); assert.equal(repeated.body.idempotent, true); const [item] = await adminSql`SELECT id,published_version,current_version FROM knowledge_items WHERE tenant_id=${owner.tenant.id} AND kind='faq'`; assert.ok(item); await verifyBulkPublishing(owner, other, importId, item.id); const updatedDoc = await upload(owner.access_token, 'hours-update.txt', 'Q: What are your opening hours?\nA: Updated hours are 10 to 6.\n'); const updatedImport = await processFaq(owner.access_token, updatedDoc); const updatedConfirm = await request('POST', `/api/v1/tenant/faq-imports/${updatedImport}/confirm`, owner.access_token); assert.equal(updatedConfirm.response.status, 200); const [updated] = await adminSql`SELECT current_version,published_version,status FROM knowledge_items WHERE id=${item.id}`; assert.equal(Number(updated.published_version), 1); assert.equal(Number(updated.current_version), 2); assert.equal(updated.status, 'draft'); const importPublish = await request('POST', `/api/v1/tenant/faq-imports/${updatedImport}/publish`, owner.access_token); assert.equal(importPublish.response.status, 200, JSON.stringify(importPublish.body)); assert.equal(importPublish.body.published, 1); const [jobsBeforeRepeat] = await adminSql`SELECT COUNT(*)::int AS count FROM knowledge_jobs WHERE tenant_id=${owner.tenant.id} AND knowledge_item_id=${item.id} AND job_type='index'`; const repeatedPublish = await request('POST', `/api/v1/tenant/faq-imports/${updatedImport}/publish`, owner.access_token); assert.equal(repeatedPublish.response.status, 200, JSON.stringify(repeatedPublish.body)); assert.equal(repeatedPublish.body.already_published, 1); const [jobsAfterRepeat] = await adminSql`SELECT COUNT(*)::int AS count FROM knowledge_jobs WHERE tenant_id=${owner.tenant.id} AND knowledge_item_id=${item.id} AND job_type='index'`; assert.equal(Number(jobsAfterRepeat.count), Number(jobsBeforeRepeat.count), 'Repeated FAQ publishing created another index job.'); console.log('Module 3.4 live MinIO FAQ upload, review, tenant isolation, bulk publishing, idempotent import publishing, and published revision preservation passed.'); } finally { for (const tenantId of tenantIds) await cleanupObjects(tenantId).catch(() => undefined); if (tenantIds.length) await adminSql.begin(async (sql) => { await sql`SELECT set_config('app.security_record_maintenance','on',true)`; await sql`DELETE FROM tenants WHERE id = ANY(${tenantIds}::uuid[])`; }).catch(() => undefined); if (server) await new Promise((resolve) => server.close(resolve)); await Promise.all([adminSql.end(), closeDbClient(), closeRateLimiterRedis()]); } }
verify().catch((error) => { console.error('Module 3.4 live acceptance failed:', error.message); process.exitCode = 1; });
