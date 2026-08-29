const assert = require('node:assert/strict');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });

const { IntentRouter, OpenRouterIntentProvider } = require('../dist/modules/assistant/intent-router.js');
const { resolveConversationDecision } = require('../dist/modules/assistant/agent-orchestrator.js');

if (process.env.GENERATION_PROVIDER !== 'openrouter' || !process.env.OPENROUTER_API_KEY) {
  throw new Error('Live semantic evaluation requires GENERATION_PROVIDER=openrouter and OPENROUTER_API_KEY.');
}

const activeProduct = { knowledge_item_id: '10000000-0000-4000-8000-000000000001', name: 'AirPods Pro', sku: 'APPLE-AIRPODS-PRO' };
const fixtures = [
  { name: 'stale support cannot override details', message: 'give me more details about AirPods Pro', context: { previous_semantic_state: { intent: 'support', answer_type: 'warranty' } }, expected: ['product_search', 'product_details'] },
  { name: 'warranty typo', message: 'have warrnenty for that?', expected: ['support', 'warranty'] },
  { name: 'handoff confirmation with offer', message: 'sure', context: { recent_turns: [{ role: 'assistant', content: 'Would you like me to connect you with the team?' }] }, expected: ['human_request', 'handoff'] },
  { name: 'confirmation without offer stays social', message: 'sure', context: { recent_turns: [{ role: 'assistant', content: 'The product is available.' }] }, expected: ['social', 'general'] },
  { name: 'team request', message: 'yes i want connect with team', expected: ['human_request', 'handoff'] },
  { name: 'natural semantic handoff', message: 'I do not want to keep handling this alone. Can a person take over?', expected: ['human_request', 'handoff'] },
  { name: 'handoff cancellation', message: 'i do not need human help', expected: ['cancel_handoff', 'handoff'] },
  { name: 'romanized warranty', message: 'warrenty ekak tiyanwda mekata?', locale: 'si-Latn', expected: ['support', 'warranty'] },
  { name: 'all-details follow-up', message: 'give me all details', context: { active_product: activeProduct, request_focus: { answer_type: 'product_details', scope: 'summary', product: activeProduct, clarification_count: 0, last_clarification: null } }, resolve: true, expected: ['product_search', 'product_details', 'all'] },
];

function expectedMatch(actual, expected) {
  return expected.every((value, index) => actual[index] === value);
}

async function main() {
  const router = new IntentRouter(new OpenRouterIntentProvider());
  const results = [];
  for (const fixture of fixtures) {
    const started = performance.now();
    const routed = await router.route(fixture.message, fixture.locale || 'en', fixture.context || {});
    const decision = fixture.resolve ? resolveConversationDecision(fixture.message, routed.decision, fixture.context || { authority: 'customer_context_only' }) : routed.decision;
    const actual = [decision.intent, decision.answer_type, ...(fixture.resolve ? [decision.scope] : [])];
    const attempt = routed.attempts.at(-1);
    results.push({
      name: fixture.name,
      expected: fixture.expected,
      actual,
      pass: expectedMatch(actual, fixture.expected),
      confidence: decision.confidence,
      route: decision.route,
      reason_code: decision.reason_code,
      provider_calls: routed.attempts.length,
      latency_ms: Math.round(performance.now() - started),
      prompt_tokens: routed.attempts.reduce((sum, item) => sum + (item.promptTokens || 0), 0),
      completion_tokens: routed.attempts.reduce((sum, item) => sum + (item.completionTokens || 0), 0),
      provider_cost_usd: routed.attempts.reduce((sum, item) => sum + (Number(item.providerCost) || 0), 0),
      model: attempt?.model || null,
    });
  }
  const passed = results.filter((result) => result.pass).length;
  const providerCalls = results.reduce((sum, result) => sum + result.provider_calls, 0);
  const metrics = {
    total: results.length,
    passed,
    accuracy: passed / results.length,
    average_latency_ms: Math.round(results.reduce((sum, result) => sum + result.latency_ms, 0) / results.length),
    provider_calls: providerCalls,
    prompt_tokens: results.reduce((sum, result) => sum + result.prompt_tokens, 0),
    completion_tokens: results.reduce((sum, result) => sum + result.completion_tokens, 0),
    provider_cost_usd: results.reduce((sum, result) => sum + result.provider_cost_usd, 0).toFixed(8),
  };
  console.log(JSON.stringify({ model: results.find((result) => result.model)?.model || process.env.OPENROUTER_PRIMARY_MODEL, metrics, results }, null, 2));
  assert.ok(providerCalls > 0, 'The live evaluator did not reach the configured provider.');
  if (metrics.accuracy < 0.7) throw new Error(`Live semantic accuracy ${metrics.accuracy.toFixed(2)} is below the 0.70 release floor.`);
  console.log(`Live semantic routing verification passed the 0.70 floor: ${passed}/${results.length}.`);
}

main().catch((error) => { console.error(`Live semantic routing verification failed: ${error.message || error}`); process.exitCode = 1; });
