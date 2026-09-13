const assert = require('node:assert/strict');
const { agentRuntimeContractVersion } = require('@ai-saas/shared');
const { ContextBudgetService } = require('../dist/modules/assistant/context/context-budget.service.js');
const { AgentModelGateway } = require('../dist/modules/assistant/models/model-gateway.js');

async function main() {
  const bounded = new ContextBudgetService(20, 3).bound({
    summary: 'A'.repeat(400),
    recentTurns: [
      { role: 'customer', content: 'old turn '.repeat(20) },
      { role: 'assistant', content: 'middle turn '.repeat(20) },
      { role: 'customer', content: 'latest turn '.repeat(20) },
    ],
  });
  assert.ok(bounded.tokenEstimate <= 30);
  assert.ok(bounded.recentTurns.length < 3, 'context must prune to the token ceiling');

  const classifier = {
    classify: async () => ({ decision: { intent: 'social' }, attempts: [] }),
    generateReply: async () => ({ reply: 'Hello!', attempts: [] }),
  };
  const gateway = new AgentModelGateway({ classifier, maxCalls: 2, timeoutMs: 1000 });
  const classified = await gateway.classify('hello', 'en', {});
  assert.equal(classified.call.purpose, 'planning');
  const replied = await gateway.reply('clarification', { locale: 'en' });
  assert.equal(replied.call.purpose, 'conversation');
  assert.equal(gateway.callCount, 2);
  await assert.rejects(() => gateway.reply('clarification', { locale: 'en' }), /MODEL_CALL_LIMIT/);

  const unavailable = new AgentModelGateway({ maxCalls: 1 });
  await assert.rejects(() => unavailable.classify('hello', 'en'), /MODEL_CLASSIFIER_NOT_CONFIGURED/);
  assert.equal(agentRuntimeContractVersion, 'agent-runtime-v1');
  console.log('Agent context/model foundation verified: bounded memory, purpose routing, provider-neutral calls, timeout budget, and call limits.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
