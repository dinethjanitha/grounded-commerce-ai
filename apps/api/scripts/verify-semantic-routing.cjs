const assert = require('node:assert/strict');
const { IntentRouter } = require('../dist/modules/assistant/intent-router.js');
const { resolveConversationDecision } = require('../dist/modules/assistant/agent-orchestrator.js');

const activeProduct = { knowledge_item_id: '10000000-0000-4000-8000-000000000001', name: 'AirPods Pro', sku: 'APPLE-AIRPODS-PRO' };
const base = (overrides = {}) => ({
  intent: 'out_of_scope', confidence: .9, route: 'provider', reason_code: 'PROVIDER_CLASSIFICATION', speech_act: 'question',
  answer_type: 'general', scope: 'summary', customer_name: null, casual_reply: null, canonical_query: null,
  product_mentions: [], requested_locale: null, entity_type: 'unknown', lookup_mode: 'specific',
  conversation_goal: 'unknown', requested_information: [], missing_information: [], recommended_action: 'clarify_intent', language_style: 'english',
  ...overrides,
});

const cases = [
  { name: 'stale support cannot override details', message: 'give me more details about AirPods Pro', provider: base({ intent: 'support', answer_type: 'support', product_mentions: ['AirPods Pro'] }), context: { previous_semantic_state: { intent: 'support', answer_type: 'warranty' } }, expected: ['product_search', 'product_details'] },
  { name: 'warranty typo', message: 'have warrnenty for that?', provider: base({ intent: 'support', answer_type: 'warranty', speech_act: 'question', conversation_goal: 'get_information' }), expected: ['support', 'warranty'] },
  { name: 'handoff confirmation with offer', message: 'sure', provider: base({ intent: 'social', answer_type: 'general', speech_act: 'acknowledgement' }), context: { recent_turns: [{ role: 'assistant', content: 'Would you like me to connect you with the team?' }] }, expected: ['human_request', 'handoff'] },
  { name: 'confirmation without offer stays social', message: 'sure', provider: base({ intent: 'social', answer_type: 'general', speech_act: 'acknowledgement' }), context: { recent_turns: [{ role: 'assistant', content: 'The product is available.' }] }, expected: ['social', 'general'] },
  { name: 'team request', message: 'yes i want connect with team', provider: base({ intent: 'out_of_scope', answer_type: 'general' }), expected: ['human_request', 'handoff'] },
  { name: 'semantic handoff', message: 'i need someone from your team', provider: base({ intent: 'human_request', answer_type: 'handoff', speech_act: 'handoff', conversation_goal: 'speak_to_human', recommended_action: 'request_handoff' }), expected: ['human_request', 'handoff'] },
  { name: 'semantic handoff question with human signal', message: 'Can a person take over this conversation?', provider: base({ intent: 'human_request', answer_type: 'handoff', speech_act: 'question', conversation_goal: 'speak_to_human', recommended_action: 'request_handoff' }), expected: ['human_request', 'handoff'] },
  { name: 'handoff cancellation', message: 'i do not need human help', provider: base({ intent: 'out_of_scope', answer_type: 'general' }), expected: ['cancel_handoff', 'handoff'] },
  { name: 'multilingual warranty', message: 'warrenty ekak tiyanwda mekata?', provider: base({ intent: 'support', answer_type: 'warranty', language_style: 'sinhala_romanized' }), expected: ['support', 'warranty'] },
  { name: 'all-details follow-up', message: 'give me all details', provider: base({ intent: 'sales_discovery', answer_type: 'general', scope: 'all', speech_act: 'follow_up' }), context: { active_product: activeProduct, request_focus: { answer_type: 'product_details', scope: 'summary', product: activeProduct, clarification_count: 0, last_clarification: null } }, resolve: true, expected: ['product_search', 'product_details', 'all'] },
];

async function main() {
  const byMessage = new Map(cases.map((test) => [test.message, test.provider]));
  const router = new IntentRouter({ classify: async (message) => ({ decision: byMessage.get(message), attempts: [] }) });
  const counts = new Map();
  for (const test of cases) {
    const routed = await router.route(test.message, test.message.includes('warrenty ekak') ? 'si-Latn' : 'en', test.context || {});
    const decision = test.resolve ? resolveConversationDecision(test.message, routed.decision, test.context || { authority: 'customer_context_only' }) : routed.decision;
    const actual = [decision.intent, decision.answer_type, ...(test.resolve ? [decision.scope] : [])];
    const passed = test.expected.every((value, index) => actual[index] === value);
    const key = test.expected[0]; counts.set(key, (counts.get(key) || { passed: 0, total: 0 })); counts.get(key).total += 1; if (passed) counts.get(key).passed += 1;
    assert.ok(passed, `${test.name}: expected ${test.expected.join('/')} but received ${actual.join('/')}`);
  }
  const metrics = Object.fromEntries([...counts].map(([intent, value]) => [intent, { ...value, accuracy: value.passed / value.total }]));
  console.log(`Semantic routing verification passed: ${cases.length} fixtures, metrics=${JSON.stringify(metrics)}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
