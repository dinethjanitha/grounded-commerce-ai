const assert = require('node:assert/strict');
const { resolveRetrievalOutcome } = require('../dist/modules/retrieval/retrieval-resolution.js');

const exact = resolveRetrievalOutcome([{ reference_id: 'e1', product: { name: 'iPhone 12', price: '699' } }], ['iphone 12']);
assert.equal(exact.outcome, 'exact');
assert.equal(exact.exact_match, true);

const alternative = resolveRetrievalOutcome([{ reference_id: 'e2', product: { name: 'iPhone 15' } }], ['iphone 12']);
assert.equal(alternative.outcome, 'alternative');
assert.deepEqual(alternative.alternative_reference_ids, ['e2']);

const missing = resolveRetrievalOutcome([], ['iphone 99']);
assert.equal(missing.outcome, 'not_found');

const conflict = resolveRetrievalOutcome([
  { reference_id: 'e3', product: { name: 'iPhone 12', price: '699' } },
  { reference_id: 'e4', product: { name: 'iPhone 12', price: '799' } },
], ['iphone 12']);
assert.equal(conflict.outcome, 'conflict');

const unavailable = resolveRetrievalOutcome([], ['iphone 12'], 'RAG_TIMEOUT');
assert.equal(unavailable.outcome, 'unavailable');
assert.equal(unavailable.error_code, 'RAG_TIMEOUT');

console.log('Agent-compatible retrieval resolution verified: exact, alternative, not-found, conflict, and unavailable outcomes.');
