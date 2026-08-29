const assert = require('node:assert/strict');
const { buildGroundedContract } = require('@ai-saas/shared');
const { evaluateResponseQuality } = require('../dist/modules/generation/response-quality.js');
const { executePreparedResponse } = require('../dist/modules/generation/generation.service.js');
const { finalizeGeneratedResponse } = require('../dist/modules/generation/generation.validation.js');

const ids = {
  tenant: '11111111-1111-4111-8111-111111111111',
  item: '22222222-2222-4222-8222-222222222222',
  revision: '33333333-3333-4333-8333-333333333333',
};

function contract(query = 'What does KEY-100 cost?', locale = 'en') {
  return buildGroundedContract({
    query,
    locale,
    channel: 'web',
    tenantId: ids.tenant,
    conversationPlan: {
      conversation_goal: 'get_information',
      requested_information: ['current price'],
      missing_information: [],
      recommended_action: 'search_knowledge',
      language_style: locale === 'si-Latn' ? 'sinhala_romanized' : 'english',
    },
    evidence: [{
      tenant_id: ids.tenant,
      lifecycle_status: 'published',
      status: 'published',
      knowledge_item_id: ids.item,
      revision_id: ids.revision,
      chunk_id: 'product:KEY-100',
      chunk_type: 'product',
      title: 'Keyboard',
      content: 'Keyboard KEY-100 costs 89.99 USD and is in stock.',
      hierarchy: [],
      source_location: {},
      product: { name: 'Keyboard', sku: 'KEY-100', price: '89.99', currency: 'USD', availability: 'in stock', product_url: 'https://example.com/keyboard' },
    }],
  });
}

function alternativeContract() {
  return buildGroundedContract({
    query: 'Do you have iPhone 15?', answerType: 'availability', productMentions: ['iPhone 15'], locale: 'en', channel: 'web', tenantId: ids.tenant,
    conversationPlan: { conversation_goal: 'get_information', requested_information: ['availability'], missing_information: [], recommended_action: 'search_knowledge', language_style: 'english' },
    evidence: [{
      tenant_id: ids.tenant, lifecycle_status: 'published', status: 'published', knowledge_item_id: ids.item, revision_id: ids.revision,
      chunk_id: 'product:iphone12', chunk_type: 'product', title: 'iPhone 12', content: 'iPhone 12 is in stock for 599.00 USD.', hierarchy: [], source_location: {},
      product: { name: 'iPhone 12', sku: 'IPH-12', price: '599.00', currency: 'USD', availability: 'in stock', product_url: 'https://example.com/iphone12' },
    }],
  });
}

function policyContract() {
  return buildGroundedContract({
    query: 'Can I return this product?', answerType: 'support', productMentions: ['iPhone 15'], locale: 'en', channel: 'web', tenantId: ids.tenant,
    conversationPlan: { conversation_goal: 'get_support', requested_information: ['return policy'], missing_information: [], recommended_action: 'search_knowledge', language_style: 'english' },
    evidence: [
      {
        tenant_id: ids.tenant, lifecycle_status: 'published', status: 'published', knowledge_item_id: ids.item, revision_id: ids.revision,
        chunk_id: 'product:iphone15', chunk_type: 'product', title: 'iPhone 15', content: 'iPhone 15 product record.', hierarchy: [], source_location: {},
        product: { name: 'iPhone 15', sku: 'IPH-15' },
      },
      {
        tenant_id: ids.tenant, lifecycle_status: 'published', status: 'published', knowledge_item_id: '44444444-4444-4444-8444-444444444444', revision_id: '55555555-5555-4555-8555-555555555555',
        chunk_id: 'policy:returns', chunk_type: 'policy', title: 'Return policy', content: 'Unused products can be returned within 30 calendar days with proof of purchase. A return handling fee is 20 USD.', hierarchy: [], source_location: {},
      },
    ],
  });
}

function output(prepared, answer) {
  return { ...prepared.preview, answer, product_cards: [], citations: prepared.preview.citations, fallback: null, handoff: false };
}

function result(prepared, answer) {
  return {
    output: output(prepared, answer), provider: 'openrouter', model: 'test/model', requestedRoute: 'primary',
    providerRequestId: null, promptTokens: 10, completionTokens: 10, totalTokens: 20, latencyMs: 1,
    attempts: 1, fallbackModelUsed: false, providerCost: null,
    attemptRecords: [{ attemptNumber: 1, provider: 'openrouter', model: 'test/model', providerRequestId: null, status: 'completed', failureCode: null, promptTokens: 10, completionTokens: 10, totalTokens: 20, providerCost: null, latencyMs: 1, fallbackModelUsed: false }],
  };
}

async function main() {
  const prepared = contract();
  const good = evaluateResponseQuality(prepared.request, output(prepared, 'The Keyboard KEY-100 costs 89.99 USD and is in stock.'));
  assert.equal(good.decision, 'pass');

  const generic = evaluateResponseQuality(prepared.request, output(prepared, 'I found verified information relevant to your question.'));
  assert.equal(generic.decision, 'repair');
  assert.ok(generic.failure_codes.includes('GOAL_MISALIGNED'));
  assert.ok(generic.failure_codes.includes('EVIDENCE_NOT_REFLECTED'));

  const romanized = contract('meka price kiyada?', 'si-Latn');
  const wrongLanguage = evaluateResponseQuality(romanized.request, output(romanized, 'The Keyboard KEY-100 costs 89.99 USD and is in stock.'));
  assert.equal(wrongLanguage.decision, 'repair');
  assert.ok(wrongLanguage.failure_codes.includes('LANGUAGE_STYLE_MISMATCH'));
  const translated = evaluateResponseQuality(romanized.request, output(romanized, 'Meka KEY-100 eke mila 89.99 USD.'));
  assert.equal(translated.decision, 'pass');

  const alternative = alternativeContract();
  const alternativeOutput = (answer) => ({ ...alternative.preview, answer, product_cards: alternative.preview.product_cards, citations: alternative.preview.citations, fallback: null, handoff: false });
  const vagueAlternative = evaluateResponseQuality(alternative.request, alternativeOutput('I found verified information relevant to your question.'));
  assert.equal(vagueAlternative.decision, 'repair');
  assert.ok(vagueAlternative.failure_codes.includes('ALTERNATIVE_REQUEST_NOT_ACKNOWLEDGED'));
  assert.ok(vagueAlternative.failure_codes.includes('ALTERNATIVE_NOT_OFFERED'));
  const clearAlternative = evaluateResponseQuality(alternative.request, alternativeOutput("I couldn't find an exact verified catalog match for iPhone 15, but iPhone 12 is currently in stock."));
  assert.equal(clearAlternative.decision, 'repair');
  assert.ok(clearAlternative.failure_codes.includes('ALTERNATIVE_OFFER_TOO_DETAILED'));
  assert.ok(clearAlternative.failure_codes.includes('INTERNAL_LANGUAGE_EXPOSED'));
  const permissionAlternative = evaluateResponseQuality(alternative.request, alternativeOutput("I couldn't find iPhone 15 in the current catalog, but I do have iPhone 12 as another option. Would you like to hear more about it?"));
  assert.equal(permissionAlternative.decision, 'pass');

  const policy = policyContract();
  const policyOutput = (answer) => ({ ...policy.preview, answer, product_cards: [], citations: policy.preview.citations, fallback: null, handoff: false });
  const supportedPolicy = finalizeGeneratedResponse(policyOutput('Yes, you can return the iPhone 15 within 30 calendar days with proof of purchase [2].'), policy.request, policy.preview);
  assert.equal(supportedPolicy.state, 'supported');
  assert.equal(supportedPolicy.product_cards.length, 0);
  assert.throws(
    () => finalizeGeneratedResponse(policyOutput('Yes, you can return the iPhone 15 within 45 calendar days.'), policy.request, policy.preview),
    /UNSUPPORTED_NUMERIC_CLAIM/,
  );
  assert.throws(
    () => finalizeGeneratedResponse(policyOutput('The return handling fee for the iPhone 15 is 20 USD.'), policy.request, policy.preview),
    /UNSUPPORTED_NUMERIC_CLAIM/,
  );

  let calls = 0;
  const repaired = await executePreparedResponse(prepared, {
    generate: async (request, route, options) => {
      calls += 1;
      if (calls === 1) return result(prepared, 'I found verified information relevant to your question.');
      assert.match(options.repairInstruction, /response-quality checks/i);
      return result(prepared, 'The Keyboard KEY-100 costs 89.99 USD and is in stock.');
    },
  });
  assert.equal(calls, 2);
  assert.equal(repaired.result.generation.status, 'completed');
  assert.equal(repaired.result.generation.reason, 'OUTPUT_QUALITY_REPAIRED');
  assert.equal(repaired.result.response.answer, 'The Keyboard KEY-100 costs 89.99 USD and is in stock.');
  assert.equal(repaired.attempts.length, 2);

  const deterministicFallback = await executePreparedResponse(prepared, {
    generate: async () => ({ ...result(prepared, 'I found verified information relevant to your question.'), provider: 'deterministic', model: 'deterministic-grounded-v1', attemptRecords: [{ ...result(prepared, 'I found verified information relevant to your question.').attemptRecords[0], provider: 'deterministic', model: 'deterministic-grounded-v1' }] }),
  });
  assert.equal(deterministicFallback.result.generation.status, 'invalid_output');
  assert.equal(deterministicFallback.result.generation.reason, 'OUTPUT_QUALITY_REJECTED');
  assert.equal(deterministicFallback.attempts.length, 1);

  console.log('Response quality acceptance passed: goal alignment, evidence reflection, policy validation, language style, and one bounded repair.');
}

main().catch((error) => { console.error(error); process.exit(1); });
