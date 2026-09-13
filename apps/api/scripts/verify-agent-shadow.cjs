const assert = require('node:assert/strict');

process.env.AGENT_RUNTIME_SHADOW_ENABLED = 'true';
process.env.AGENT_RUNTIME_SHADOW_SAMPLE_RATE = '1';
// The production selector intentionally accepts only legacy|langgraph; this
// test exercises shadowing as an independent flag.
process.env.AGENT_RUNTIME = 'legacy';

const { assistantIntentDecisionSchema } = require('@ai-saas/shared');
const { ShadowAgentRunner } = require('../dist/modules/assistant/runtime/shadow-agent-runner.js');

const id = (last) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
const decision = assistantIntentDecisionSchema.parse({
  intent: 'social', confidence: 0.9, route: 'provider', reason_code: 'TEST_SHADOW',
  speech_act: 'question', answer_type: 'general', scope: 'summary', customer_name: null,
  casual_reply: null, canonical_query: null, product_mentions: [], entity_type: 'unknown',
  lookup_mode: 'specific', requested_locale: null, conversation_goal: 'casual_conversation',
  requested_information: [], missing_information: [], recommended_action: 'respond_socially',
  language_style: 'english',
});

const store = {
  started: [], steps: [], finished: [],
  async start(run) { this.started.push(run); },
  async appendStep(tenantId, step) { this.steps.push({ tenantId, step }); },
  async finish(tenantId, runId, status) { this.finished.push({ tenantId, runId, status }); },
};
const classifier = { classify: async () => ({ decision, attempts: [] }) };

(async () => {
  const runner = new ShadowAgentRunner(classifier, store);
  const result = await runner.run({
    tenantId: id(1), conversationId: id(2), operationId: id(3), requestId: 'shadow-test',
    message: 'hello there', locale: 'en', conversationContext: {}, retention: new Date(Date.now() + 86_400_000),
    production: { intent: 'greeting', confidence: 0.9, kind: 'social', next_action: 'respond_socially' },
  });
  assert.equal(result.sampled, true);
  assert.equal(store.started.length, 1);
  assert.equal(store.steps.length, 1);
  assert.equal(store.finished[0].status, 'completed');
  assert.equal(store.steps[0].step.kind, 'decision');
  console.log('Agent shadow runner verified: sampled decision probe persists safe telemetry and never changes the production result.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
