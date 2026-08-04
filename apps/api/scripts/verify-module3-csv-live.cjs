const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');
const bcrypt = require('bcryptjs');
const { S3Client, HeadBucketCommand, CreateBucketCommand, PutBucketCorsCommand, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
const { app } = require('../dist/app.js');
const { closeDbClient } = require('@ai-saas/shared');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');

const required = ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'S3_BUCKET_NAME', 'RAG_INTERNAL_API_KEY'];
for (const name of required) if (!process.env[name]) throw new Error(`${name} is required.`);

const s3 = new S3Client({
  region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined,
  forcePathStyle: Boolean(process.env.S3_ENDPOINT),
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  credentials: process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
    ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } : undefined,
});
const bucket = process.env.S3_BUCKET_NAME;
const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 2 });
const appSqlA = postgres(process.env.DATABASE_URL, { max: 1 });
const appSqlB = postgres(process.env.DATABASE_URL, { max: 1 });
const suffix = crypto.randomBytes(6).toString('hex');
const password = 'Catalog-live-password-123';
let server;
let baseUrl;
const tenantIds = [];

async function body(response) { const text = await response.text(); return text ? JSON.parse(text) : null; }
async function request(method, route, token, value) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (value !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${route}`, { method, headers, body: value === undefined ? undefined : JSON.stringify(value) });
  return { response, body: await body(response) };
}
async function ensureBucket() {
  try { await s3.send(new HeadBucketCommand({ Bucket: bucket })); }
  catch { await s3.send(new CreateBucketCommand({ Bucket: bucket })); }
  try {
    await s3.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: [{ AllowedHeaders: ['*'], AllowedMethods: ['PUT', 'HEAD'], AllowedOrigins: ['http://localhost:3000'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }] } }));
  } catch (error) {
    if (error?.name !== 'NotImplemented') throw error;
  }
}
async function register(label) {
  const email = `${label}-${suffix}@example.test`;
  const result = await request('POST', '/api/v1/auth/register', null, { company_name: `Catalog ${label}`, domain: `${label}-${suffix}.test`, vertical: 'ecommerce', full_name: `${label} Owner`, email, password });
  assert.equal(result.response.status, 201, `Registration failed: ${JSON.stringify(result.body)}`);
  tenantIds.push(result.body.tenant.id);
  return { ...result.body, email };
}
async function upload(token, filename, csv) {
  const data = Buffer.from(csv, 'utf8'); const checksum = crypto.createHash('sha256').update(data).digest('hex');
  const initiation = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename, mime_type: 'text/csv', size_bytes: data.length, checksum_sha256: checksum });
  assert.equal(initiation.response.status, 201, `Upload initiation failed: ${JSON.stringify(initiation.body)}`);
  assert.ok(initiation.body.upload_url, 'A new upload did not return a presigned URL.');
  assert.equal('object_key' in initiation.body.document, false, 'Upload initiation exposed an object key.');
  const resumed = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename, mime_type: 'text/csv', size_bytes: data.length, checksum_sha256: checksum });
  assert.equal(resumed.response.status, 201); assert.equal(resumed.body.idempotent, true);
  assert.equal(resumed.body.document.id, initiation.body.document.id); assert.ok(resumed.body.upload_url, 'An interrupted upload did not receive a fresh presigned URL.');
  assert.equal('object_key' in resumed.body.document, false, 'A resumed upload exposed an object key.');
  const put = await fetch(resumed.body.upload_url, { method: 'PUT', headers: { 'Content-Type': 'text/csv', 'Content-Length': String(data.length) }, body: data });
  assert.ok(put.ok, `Presigned MinIO PUT failed with ${put.status}.`);
  const completion = await request('POST', '/api/v1/tenant/documents/upload-complete', token, { document_id: initiation.body.document.id });
  assert.equal(completion.response.status, 200, `Upload completion failed: ${JSON.stringify(completion.body)}`);
  assert.equal(completion.body.job.status, 'queued');
  const duplicate = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename, mime_type: 'text/csv', size_bytes: data.length, checksum_sha256: checksum });
  assert.equal(duplicate.response.status, 201); assert.equal(duplicate.body.idempotent, true); assert.equal(duplicate.body.upload_url, null);
  return completion.body.document.id;
}
async function verifyRejectedUpload(token, tenantId, filename, declaredData, uploadedData, expectedError) {
  assert.equal(declaredData.length, uploadedData.length, 'Rejected-upload fixtures must have equal byte lengths.');
  const checksum = crypto.createHash('sha256').update(declaredData).digest('hex');
  const initiation = await request('POST', '/api/v1/tenant/documents/upload-init', token, { filename, mime_type: 'text/csv', size_bytes: uploadedData.length, checksum_sha256: checksum });
  assert.equal(initiation.response.status, 201);
  const put = await fetch(initiation.body.upload_url, { method: 'PUT', headers: { 'Content-Type': 'text/csv', 'Content-Length': String(uploadedData.length) }, body: uploadedData });
  assert.ok(put.ok);
  const completion = await request('POST', '/api/v1/tenant/documents/upload-complete', token, { document_id: initiation.body.document.id });
  assert.equal(completion.response.status, 400); assert.match(completion.body.error, expectedError);
  const jobs = await adminSql`SELECT id FROM document_ingestion_jobs WHERE tenant_id=${tenantId} AND document_id=${initiation.body.document.id}`;
  assert.equal(jobs.length, 0, 'A rejected object created an ingestion job.');
}
async function processAndFind(token, documentId) {
  await fetch('http://127.0.0.1:8000/v1/catalog-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } }).catch(() => undefined);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const list = await request('GET', '/api/v1/tenant/catalog-imports', token);
    assert.equal(list.response.status, 200);
    const item = list.body.imports.find((candidate) => candidate.id && candidate.job_stage === 'awaiting_review');
    if (item) {
      const [matches] = await adminSql`SELECT document_id FROM catalog_imports WHERE id=${item.id}`;
      if (matches?.document_id === documentId) return item.id;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('CSV ingestion did not reach awaiting_review.');
}
async function cleanupObjects(tenantId) {
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `tenants/${tenantId}/` }));
  if (listed.Contents?.length) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: listed.Contents.map((object) => ({ Key: object.Key })) } }));
}
async function verifyWorkerLeases(tenantId) {
  const documentId = crypto.randomUUID(); const jobId = crypto.randomUUID();
  await adminSql`INSERT INTO documents (id,tenant_id,title,source_type,status,original_filename,file_extension,mime_type,object_key,file_size_bytes,checksum_sha256)
    VALUES (${documentId},${tenantId},'missing-worker-test.csv','upload','ready','missing-worker-test.csv','csv','text/csv',${`tenants/${tenantId}/documents/missing-worker-test.csv`},10,${'a'.repeat(64)})`;
  await adminSql`INSERT INTO document_ingestion_jobs (id,tenant_id,document_id,status,stage,attempts,started_at,locked_at,heartbeat_at)
    VALUES (${jobId},${tenantId},${documentId},'processing','downloading',0,CURRENT_TIMESTAMP-INTERVAL '10 minutes',CURRENT_TIMESTAMP-INTERVAL '10 minutes',CURRENT_TIMESTAMP-INTERVAL '10 minutes')`;
  const claims = await Promise.all([
    appSqlA`SELECT * FROM claim_csv_ingestion_job(${'acceptance-a'},${30})`,
    appSqlB`SELECT * FROM claim_csv_ingestion_job(${'acceptance-b'},${30})`,
  ]);
  assert.ok(claims[0].length + claims[1].length <= 1, 'Two workers claimed the same abandoned job.');
  const [claimed] = await adminSql`SELECT attempts,status FROM document_ingestion_jobs WHERE id=${jobId}`;
  assert.equal(Number(claimed.attempts), 1, 'The abandoned job was not recovered exactly once.');
  await adminSql`UPDATE document_ingestion_jobs SET status='queued',stage='queued',attempts=0,available_at=CURRENT_TIMESTAMP,lock_token=NULL,worker_id=NULL,locked_at=NULL,heartbeat_at=NULL WHERE id=${jobId}`;
  await fetch('http://127.0.0.1:8000/v1/catalog-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const [retry] = await adminSql`SELECT status,stage,attempts,error_code,available_at > CURRENT_TIMESTAMP AS delayed FROM document_ingestion_jobs WHERE id=${jobId}`;
    if (retry.stage === 'retry_wait') {
      assert.equal(retry.status, 'queued'); assert.equal(Number(retry.attempts), 1); assert.equal(retry.error_code, 'CATALOG_WORKER_ERROR'); assert.equal(retry.delayed, true);
      await adminSql`UPDATE document_ingestion_jobs SET status='queued',stage='queued',attempts=4,available_at=CURRENT_TIMESTAMP,lock_token=NULL,worker_id=NULL WHERE id=${jobId}`;
      await fetch('http://127.0.0.1:8000/v1/catalog-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } });
      for (let finalAttempt = 0; finalAttempt < 20; finalAttempt += 1) {
        const [terminal] = await adminSql`SELECT status,stage,attempts,error_code FROM document_ingestion_jobs WHERE id=${jobId}`;
        if (terminal.stage === 'failed') {
          assert.equal(terminal.status, 'failed'); assert.equal(Number(terminal.attempts), 5); assert.equal(terminal.error_code, 'CATALOG_WORKER_ERROR');
          await adminSql`UPDATE document_ingestion_jobs SET status='cancelled',stage='cancelled' WHERE id=${jobId}`;
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error('A transient worker failure did not become permanently failed at the attempt limit.');
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('A transient worker failure was not scheduled for retry.');
}

async function verify() {
  try {
    await ensureBucket();
    server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const owner = await register('owner'); const other = await register('other');
    const token = owner.access_token;
    await verifyWorkerLeases(owner.tenant.id);
    await verifyRejectedUpload(token, owner.tenant.id, 'checksum-rejected.csv', Buffer.from('Product,SKU\nGood,A\n'), Buffer.from('Product,SKU\nEvil,A\n'), /checksum/i);
    await verifyRejectedUpload(token, owner.tenant.id, 'signature-rejected.csv', Buffer.from('Product,SKU\nGood,B\n'), Buffer.from('Product,SKU\n\0Bad,B\n'), /signature/i);
    const firstDocument = await upload(token, 'products.csv', 'Product Name,SKU,Sale Price,Currency,Qty,Description,Product URL\r\nWidget,SKU-1,12.50,USD,4,"=HYPERLINK(""https://evil.test"")",https://shop.test/widget\r\n');
    const firstImport = await processAndFind(token, firstDocument);
    const preview = await request('GET', `/api/v1/tenant/catalog-imports/${firstImport}`, token);
    assert.equal(preview.response.status, 200); assert.equal(preview.body.import.status, 'awaiting_review');
    assert.equal(preview.body.rows.length, 1); assert.match(preview.body.rows[0].safe_preview.description, /^'=/);
    assert.equal('source_data' in preview.body.rows[0], false, 'The API exposed raw CSV source data.');
    const isolated = await request('GET', `/api/v1/tenant/catalog-imports/${firstImport}`, other.access_token);
    assert.equal(isolated.response.status, 400, 'Another tenant could read the catalog import.');
    const confirm = await request('POST', `/api/v1/tenant/catalog-imports/${firstImport}/confirm`, token);
    assert.equal(confirm.response.status, 200); assert.equal(confirm.body.created, 1); assert.equal(confirm.body.idempotent, false);
    const repeated = await request('POST', `/api/v1/tenant/catalog-imports/${firstImport}/confirm`, token);
    assert.equal(repeated.response.status, 200); assert.equal(repeated.body.idempotent, true);
    const [product] = await adminSql`SELECT id FROM knowledge_items WHERE tenant_id=${owner.tenant.id} AND kind='product'`;
    assert.ok(product, 'Confirmation did not create a product draft.');
    const publish = await request('POST', `/api/v1/tenant/knowledge/${product.id}/publish`, token);
    assert.equal(publish.response.status, 200);

    const viewerEmail = `viewer-${suffix}@example.test`; const viewerHash = await bcrypt.hash(password, 10);
    await adminSql`INSERT INTO users (tenant_id,email,password_hash,full_name,role,email_verified_at) VALUES (${owner.tenant.id},${viewerEmail},${viewerHash},'Catalog Viewer','viewer',CURRENT_TIMESTAMP)`;
    const viewerLogin = await request('POST', '/api/v1/auth/login', null, { email: viewerEmail, password });
    assert.equal(viewerLogin.response.status, 200);
    const forbidden = await request('PATCH', `/api/v1/tenant/catalog-imports/${firstImport}/mapping`, viewerLogin.body.access_token, { column_mapping: preview.body.import.column_mapping });
    assert.equal(forbidden.response.status, 403, 'A viewer changed a catalog mapping.');

    const secondDocument = await upload(token, 'products-update.csv', 'Product Name,SKU,Sale Price,Currency,Qty,Description,Product URL\nWidget,SKU-1,14.00,USD,7,Updated,https://shop.test/widget\n');
    const secondImport = await processAndFind(token, secondDocument);
    const secondConfirm = await request('POST', `/api/v1/tenant/catalog-imports/${secondImport}/confirm`, token);
    assert.equal(secondConfirm.response.status, 200); assert.equal(secondConfirm.body.created, 0); assert.equal(secondConfirm.body.revised, 1);
    const [updated] = await adminSql`SELECT current_version,published_version,status FROM knowledge_items WHERE id=${product.id}`;
    assert.equal(Number(updated.current_version), 2); assert.equal(Number(updated.published_version), 1); assert.equal(updated.status, 'draft');
    const versions = await adminSql`SELECT version FROM knowledge_item_versions WHERE knowledge_item_id=${product.id}`;
    assert.equal(versions.length, 2, 'Catalog update did not create exactly one revision.');
    const sources = await adminSql`SELECT id FROM catalog_product_sources WHERE tenant_id=${owner.tenant.id}`;
    assert.equal(sources.length, 1, 'Catalog update duplicated the stable product identity.');
    console.log('Module 3.2 upload and Module 3.3 live MinIO CSV lifecycle acceptance passed.');
  } finally {
    for (const tenantId of tenantIds) await cleanupObjects(tenantId).catch(() => undefined);
    if (tenantIds.length) await adminSql.begin(async (sql) => { await sql`SELECT set_config('app.security_record_maintenance','on',true)`; await sql`DELETE FROM tenants WHERE id = ANY(${tenantIds}::uuid[])`; }).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([adminSql.end(), appSqlA.end(), appSqlB.end(), closeDbClient(), closeRateLimiterRedis()]);
  }
}
verify().catch((error) => { console.error('Module 3 live acceptance failed:', error.message); process.exitCode = 1; });
