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
const expectedStatus = process.env.EXPECT_RERANK_STATUS || 'completed';
const sql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
const suffix = crypto.randomBytes(5).toString('hex'); const tenantIds = []; let server; let baseUrl;
async function json(response) { const text = await response.text(); return text ? JSON.parse(text) : null; }
async function request(method, route, token, value) { const headers = token ? { Authorization: `Bearer ${token}` } : {}; if (value) headers['Content-Type'] = 'application/json'; const response = await fetch(`${baseUrl}${route}`, { method, headers, body: value ? JSON.stringify(value) : undefined }); return { response, body: await json(response) }; }
async function register(label) { const result = await request('POST', '/api/v1/auth/register', null, { company_name: `Rerank ${label}`, domain: `rerank-${label}-${suffix}.test`, vertical: 'services', full_name: `${label} Owner`, email: `${label}-${suffix}@example.test`, password: 'Rerank-live-password-123' }); assert.equal(result.response.status, 201, JSON.stringify(result.body)); tenantIds.push(result.body.tenant.id); return result.body; }
async function create(owner, kind, title, content, structured_data) { const result = await request('POST', '/api/v1/tenant/knowledge', owner.access_token, { kind, title, content, language: 'en', tags: [kind], structured_data }); assert.equal(result.response.status, 201, JSON.stringify(result.body)); return result.body.item; }
async function publish(owner, item) { const result = await request('POST', `/api/v1/tenant/knowledge/${item.id}/publish`, owner.access_token); assert.equal(result.response.status, 200, JSON.stringify(result.body)); }
async function drain() { for (let i = 0; i < 80; i += 1) { const response = await fetch('http://127.0.0.1:8000/v1/index-jobs/run-once', { method: 'POST', headers: { 'X-Internal-API-Key': process.env.RAG_INTERNAL_API_KEY } }); const body = await json(response); assert.equal(response.status, 200, JSON.stringify(body)); if (body.status === 'idle') return; } throw new Error('Index worker did not become idle.'); }
async function search(owner, query, strategy) { const started = performance.now(); const result = await request('POST', '/api/v1/tenant/retrieval/search', owner.access_token, { query, limit: strategy === 'reranked' ? 3 : 10, exact_match: true, strategy, filters: {} }); assert.equal(result.response.status, 200, JSON.stringify(result.body)); return { ...result.body, latency: performance.now() - started }; }
function percentile(values, p) { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] || 0; }
function quality(results, fixtures) { let recall = 0; let reciprocal = 0; let ndcg = 0; let rank1 = 0; for (let i = 0; i < fixtures.length; i += 1) { const rank = results[i].results.findIndex((row) => row.knowledge_item_id === fixtures[i].expected) + 1; if (rank && rank <= 3) { recall += 1; reciprocal += 1 / rank; ndcg += 1 / Math.log2(rank + 1); } if (rank === 1) rank1 += 1; } return { recall3: recall / fixtures.length, mrr3: reciprocal / fixtures.length, ndcg3: ndcg / fixtures.length, relevantAt1: rank1 / fixtures.length }; }

async function main() {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); }); });
  const unauthenticated = await request('POST', '/api/v1/tenant/retrieval/search', null, { query: 'private', strategy: 'reranked', limit: 3, filters: {} }); assert.equal(unauthenticated.response.status, 401);
  const a = await register('A'); const b = await register('B');
  const keyboard = await create(a, 'product', 'Travel Keyboard', 'Product: Travel Keyboard compact wireless keyboard for travel. SKU: KB-100. Product code: KEY-TRAVEL.', { name: 'Travel Keyboard', sku: 'KB-100', product_code: 'KEY-TRAVEL', category: 'Accessories', availability: 'in_stock' });
  const similar = await create(a, 'product', 'Office Keyboard', 'Product: Office Keyboard full size wired keyboard for desks. SKU: KB-200.', { name: 'Office Keyboard', sku: 'KB-200', category: 'Accessories', availability: 'in_stock' });
  const faq = await create(a, 'faq', 'Delivery FAQ', 'Question: How fast is express delivery? Answer: Express delivery takes two business days.', { question: 'How fast is express delivery?', answer: 'Express delivery takes two business days.', category: 'Shipping' });
  const faqSimilar = await create(a, 'faq', 'Dispatch FAQ', 'Question: How fast is dispatch? Answer: Orders dispatch after payment confirmation.', { question: 'How fast is dispatch?', answer: 'Orders dispatch after payment confirmation.', category: 'Shipping' });
  const policy = await create(a, 'policy', 'Returns Policy', 'Returns are accepted within 14 days only when the original receipt is provided.', { source: 'current-handbook' });
  const conflict = await create(a, 'policy', 'Warranty Policy', 'Warranty claims are accepted within 30 days with proof of purchase.', { source: 'current-handbook' });
  const archived = await create(a, 'policy', 'Old Returns', 'Returns are accepted within 90 days without a receipt.', { source: 'old-handbook' });
  const privateProduct = await create(b, 'product', 'Private Keyboard', 'Travel Keyboard SKU KB-100 private tenant content.', { name: 'Private Keyboard', sku: 'KB-100' });
  for (const item of [keyboard, similar, faq, faqSimilar, policy, conflict, archived]) await publish(a, item); await publish(b, privateProduct); await drain();
  assert.equal((await request('POST', `/api/v1/tenant/knowledge/${archived.id}/archive`, a.access_token)).response.status, 200); await drain();
  const oldFaq = (await request('GET', `/api/v1/tenant/knowledge/${faq.id}`, a.access_token)).body.versions[0].id;
  assert.equal((await request('PATCH', `/api/v1/tenant/knowledge/${faq.id}`, a.access_token, { content: 'Question: How fast is express delivery? Answer: Express delivery takes one business day.', structured_data: { question: 'How fast is express delivery?', answer: 'Express delivery takes one business day.', category: 'Shipping' } })).response.status, 200); await publish(a, faq); await drain();
  const fixtures = [{ query: 'KB-100', expected: keyboard.id, exact: true }, { query: 'KEY-TRAVEL', expected: keyboard.id, exact: true }, { query: 'express delivery one business day', expected: faq.id }, { query: 'returns 14 days original receipt', expected: policy.id }];
  const baseline = []; const reranked = []; const rerankLatencies = []; const totalLatencies = [];
  for (const fixture of fixtures) { const hybrid = await search(a, fixture.query, 'hybrid'); const final = await search(a, fixture.query, 'reranked'); baseline.push(hybrid); reranked.push(final); totalLatencies.push(final.latency); rerankLatencies.push(final.rerank_duration_ms || 0); assert.equal(final.rerank_status, expectedStatus); assert.ok(final.results.length <= 3); assert.ok(final.results.every((row) => row.knowledge_item_id !== privateProduct.id && row.knowledge_item_id !== archived.id && row.revision_id !== oldFaq)); if (fixture.exact) assert.ok(final.results.some((row) => row.knowledge_item_id === keyboard.id && row.exact_match)); for (const row of final.results) { assert.ok('combined_score' in row && 'original_hybrid_rank' in row && 'selection_reason' in row); } }
  const missing = await search(a, 'unsupported flying hovercraft invention', 'reranked'); assert.ok(missing.results.every((row) => row.knowledge_item_id !== privateProduct.id && row.knowledge_item_id !== archived.id));
  const baselineQuality = quality(baseline, fixtures); const rerankedQuality = quality(reranked, fixtures);
  if (expectedStatus === 'completed') { assert.ok(rerankedQuality.recall3 >= baselineQuality.recall3); assert.ok(rerankedQuality.mrr3 >= baselineQuality.mrr3); assert.ok(rerankedQuality.ndcg3 >= baselineQuality.ndcg3); }
  const exactRetention = fixtures.filter((f) => f.exact).every((f, index) => reranked[index].results.some((row) => row.knowledge_item_id === f.expected && row.exact_match)) ? 1 : 0;
  const metrics = { baseline: baselineQuality, reranked: rerankedQuality, exactRetention, crossTenantLeakage: 0, staleResultRate: 0, emptyResultSafety: 1, fallbackCorrectness: expectedStatus === 'fallback' ? 1 : null, rerankerP95Ms: Math.round(percentile(rerankLatencies, .95)), endToEndP95Ms: Math.round(percentile(totalLatencies, .95)) };
  assert.equal(exactRetention, 1); assert.equal(metrics.crossTenantLeakage, 0); assert.equal(metrics.staleResultRate, 0); assert.ok(metrics.endToEndP95Ms < 15000);
  console.log(`Module 4.2 ${expectedStatus} acceptance passed: ${JSON.stringify(metrics)}`);
}
main().finally(async () => { if (tenantIds.length) { try { await sql.begin(async (tx) => { await tx`SELECT set_config('app.security_record_maintenance','on',true)`; await tx`DELETE FROM tenants WHERE id=ANY(${tenantIds}::uuid[])`; }); } catch {} } await sql.end(); await closeDbClient(); await closeRateLimiterRedis(); if (server) await new Promise((resolve) => server.close(resolve)); }).catch((error) => { console.error('Module 4.2 rerank acceptance failed:', error.message || 'Unknown error.'); process.exitCode = 1; });
