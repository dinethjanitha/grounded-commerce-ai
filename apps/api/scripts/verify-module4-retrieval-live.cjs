const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
const { app } = require('../dist/app.js');
const { closeDbClient } = require('@ai-saas/shared');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
for (const name of ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'RAG_INTERNAL_API_KEY']) if (!process.env[name]) throw new Error(`${name} is required.`);
const sql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
const suffix = crypto.randomBytes(5).toString('hex'); const tenantIds = []; let server; let baseUrl;
async function json(response) { const text = await response.text(); return text ? JSON.parse(text) : null; }
async function request(method, route, token, value) { const headers = token ? { Authorization: `Bearer ${token}` } : {}; if (value) headers['Content-Type'] = 'application/json'; const response = await fetch(`${baseUrl}${route}`, { method, headers, body: value ? JSON.stringify(value) : undefined }); return { response, body: await json(response) }; }
async function register(label) { const result = await request('POST', '/api/v1/auth/register', null, { company_name: `Retrieval ${label}`, domain: `retrieval-${label}-${suffix}.test`, vertical: 'services', full_name: `${label} Owner`, email: `${label}-${suffix}@example.test`, password: 'Retrieval-live-password-123' }); assert.equal(result.response.status, 201, JSON.stringify(result.body)); tenantIds.push(result.body.tenant.id); return result.body; }
async function create(owner, kind, title, content, structured_data) { const result = await request('POST', '/api/v1/tenant/knowledge', owner.access_token, { kind, title, content, language: 'en', tags: [kind], structured_data }); assert.equal(result.response.status, 201, JSON.stringify(result.body)); return result.body.item; }
async function publish(owner, item) { const result = await request('POST', `/api/v1/tenant/knowledge/${item.id}/publish`, owner.access_token); assert.equal(result.response.status, 200, JSON.stringify(result.body)); }
async function drain() { for (let i = 0; i < 60; i += 1) { const response = await fetch('http://127.0.0.1:8000/v1/index-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } }); const body = await json(response); assert.equal(response.status, 200, JSON.stringify(body)); if (body.status === 'idle') return; } throw new Error('Index worker did not become idle.'); }
async function search(owner, query, limit = 10, filters = {}) { const started = performance.now(); const result = await request('POST', '/api/v1/tenant/retrieval/search', owner.access_token, { query, limit, exact_match: true, filters }); assert.equal(result.response.status, 200, JSON.stringify(result.body)); return { ...result.body, latency: performance.now() - started }; }
function percentile(values, p) { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] || 0; }

async function main() {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); }); });
  const a = await register('A'); const b = await register('B');
  const product = await create(a, 'product', 'Travel Keyboard', 'Product: Travel Keyboard\nSKU: KB-100\nAvailability: in stock', { name: 'Travel Keyboard', sku: 'KB-100', product_code: 'KEY-TRAVEL', category: 'Accessories', availability: 'in_stock' });
  const faq = await create(a, 'faq', 'Delivery FAQ', 'Question: How fast is delivery?\nAnswer: Delivery takes three business days.', { question: 'How fast is delivery?', answer: 'Delivery takes three business days.', category: 'Shipping' });
  const policy = await create(a, 'policy', 'Returns Policy', 'Returns are accepted within 14 days with a receipt.', { source: 'handbook' });
  const archived = await create(a, 'product', 'Old Mouse', 'Product: Old Mouse\nSKU: OLD-1', { name: 'Old Mouse', sku: 'OLD-1' });
  const privateProduct = await create(b, 'product', 'Private Keyboard', 'Product: Private Keyboard\nSKU: KB-100', { name: 'Private Keyboard', sku: 'KB-100' });
  for (const item of [product, faq, policy, archived]) await publish(a, item); await publish(b, privateProduct); await drain();
  const archivedResult = await request('POST', `/api/v1/tenant/knowledge/${archived.id}/archive`, a.access_token); assert.equal(archivedResult.response.status, 200); await drain();
  const oldFaq = (await request('GET', `/api/v1/tenant/knowledge/${faq.id}`, a.access_token)).body.versions[0].id;
  const corrected = await request('PATCH', `/api/v1/tenant/knowledge/${faq.id}`, a.access_token, { content: 'Question: How fast is delivery?\nAnswer: Delivery takes two business days.', structured_data: { question: 'How fast is delivery?', answer: 'Delivery takes two business days.', category: 'Shipping' } }); assert.equal(corrected.response.status, 200); await publish(a, faq); await drain();

  const fixture = [
    { label: 'sku', query: 'KB-100', expected: product.id, exact: true },
    { label: 'product-code', query: 'KEY-TRAVEL', expected: product.id, exact: true },
    { label: 'faq', query: 'delivery business days', expected: faq.id },
    { label: 'policy', query: 'returns receipt 14 days', expected: policy.id },
  ];
  let hits5 = 0; let hits10 = 0; let reciprocal = 0; let exactHits = 0; const latencies = [];
  for (const test of fixture) { const result = await search(a, test.query); latencies.push(result.latency); const ids = result.results.map((row) => row.knowledge_item_id); const rank = ids.indexOf(test.expected) + 1; console.log(`Fixture ${test.label}: ${rank ? `rank ${rank}` : 'miss'}`); if (rank && rank <= 5) hits5 += 1; if (rank && rank <= 10) hits10 += 1; if (rank) reciprocal += 1 / rank; if (test.exact && rank === 1 && result.results[0].exact_match) exactHits += 1; assert.ok(result.results.every((row) => row.knowledge_item_id !== privateProduct.id)); assert.ok(result.results.every((row) => row.knowledge_item_id !== archived.id)); assert.ok(result.results.every((row) => row.revision_id !== oldFaq)); }
  const missing = await search(a, 'flying cars unavailable invention', 10, { category: `missing-${suffix}` }); latencies.push(missing.latency); assert.equal(missing.results.length, 0);
  const metrics = { recall5: hits5 / fixture.length, recall10: hits10 / fixture.length, mrr: reciprocal / fixture.length, exactSkuHitRate: exactHits / 2, emptyCorrectness: 1, crossTenantLeakage: 0, staleResultRate: 0, p95LatencyMs: Math.round(percentile(latencies, .95)) };
  console.log(`Retrieval metrics: ${JSON.stringify(metrics)}`);
  assert.equal(metrics.recall5, 1); assert.equal(metrics.recall10, 1); assert.equal(metrics.exactSkuHitRate, 1); assert.equal(metrics.crossTenantLeakage, 0); assert.equal(metrics.staleResultRate, 0); assert.ok(metrics.p95LatencyMs < 15000);
  console.log(`Module 4.1 retrieval acceptance passed (${process.env.EMBEDDING_PROVIDER || 'deterministic'}): ${JSON.stringify(metrics)}`);
}
main().finally(async () => { if (tenantIds.length) { try { await sql.begin(async (tx) => { await tx`SELECT set_config('app.security_record_maintenance','on',true)`; await tx`DELETE FROM tenants WHERE id=ANY(${tenantIds}::uuid[])`; }); } catch {} } await sql.end(); await closeDbClient(); await closeRateLimiterRedis(); if (server) await new Promise((resolve) => server.close(resolve)); }).catch((error) => { console.error('Module 4.1 retrieval acceptance failed:', error.message || 'Unknown error.'); process.exitCode = 1; });
