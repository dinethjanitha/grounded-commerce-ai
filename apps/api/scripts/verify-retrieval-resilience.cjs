const assert = require('node:assert/strict');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });

const { RetrievalService, RetrievalServiceError } = require('../dist/modules/retrieval/retrieval.service.js');

if (!process.env.RAG_INTERNAL_API_KEY) throw new Error('RAG_INTERNAL_API_KEY is required.');
const tenantId = '11111111-1111-4111-8111-111111111111';
let calls = 0;
const originalFetch = global.fetch;

async function main() {
  global.fetch = async () => {
    calls += 1;
    const error = new Error('connection refused');
    error.name = 'FetchError';
    throw error;
  };

  await assert.rejects(
    RetrievalService.search(tenantId, { query: 'first failure' }, '22222222-2222-4222-8222-222222222222'),
    (error) => error instanceof RetrievalServiceError && error.code === 'RAG_REQUEST_FAILED' && error.retryable,
  );
  assert.equal(calls, 2, 'The first failure should use the bounded two-attempt retry.');
  assert.equal(RetrievalService.health().consecutive_failures, 2);

  global.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ results: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const recovered = await RetrievalService.search(tenantId, { query: 'recovery' }, '33333333-3333-4333-8333-333333333333');
  assert.deepEqual(recovered.results, []);
  assert.equal(RetrievalService.health().circuit, 'closed');
  assert.equal(RetrievalService.health().consecutive_failures, 0);

  global.fetch = async () => {
    calls += 1;
    throw new Error('upstream unavailable');
  };
  await assert.rejects(RetrievalService.search(tenantId, { query: 'open circuit 1' }, '44444444-4444-4444-8444-444444444444'));
  await assert.rejects(RetrievalService.search(tenantId, { query: 'open circuit 2' }, '55555555-5555-4555-8555-555555555555'));
  const callsBeforeOpenCircuit = calls;
  assert.equal(RetrievalService.health().circuit, 'open');
  await assert.rejects(
    RetrievalService.search(tenantId, { query: 'circuit short circuit' }, '66666666-6666-4666-8666-666666666666'),
    (error) => error instanceof RetrievalServiceError && error.code === 'RAG_CIRCUIT_OPEN',
  );
  assert.equal(calls, callsBeforeOpenCircuit, 'An open circuit must not call the RAG service.');

  console.log('Retrieval resilience verification passed: bounded retries, recovery reset, typed failures, and circuit protection.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => { global.fetch = originalFetch; });
