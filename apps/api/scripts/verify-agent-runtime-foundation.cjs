const assert = require('node:assert/strict');
const {
  agentDecisionSchema,
  agentToolDefinitionSchema,
  agentToolRequestV1Schema,
  agentRuntimeContractVersion,
} = require('@ai-saas/shared');
const { ContextBudgetService } = require('../dist/modules/assistant/context/context-budget.service.js');
const { ToolAuthorizationService } = require('../dist/modules/assistant/policy/tool-authorization.service.js');
const { AgentToolCatalog } = require('../dist/modules/assistant/tools/agent-tool-catalog.js');
const { AgentRuntimeService } = require('../dist/modules/assistant/runtime/agent-runtime.service.js');

async function main() {
  const id = '00000000-0000-4000-8000-000000000001';
  const definition = agentToolDefinitionSchema.parse({
    contract_version: agentRuntimeContractVersion,
    name: 'knowledge.search', version: 'v1', risk: 'read_public', required_entitlement: null,
    allowed_channels: ['web'], allowed_states: ['bot_active'], requires_confirmation: false, timeout_ms: 5000,
  });
  const request = agentToolRequestV1Schema.parse({
    contract_version: agentRuntimeContractVersion, tool_call_id: id, name: definition.name, version: definition.version,
    input: { query: 'product price' }, idempotency_key: null, requires_confirmation: false,
  });
  assert.equal(request.name, 'knowledge.search');
  assert.throws(() => agentDecisionSchema.parse({
    contract_version: agentRuntimeContractVersion, action: 'use_tool', goal: 'lookup', confidence: 0.9,
    response: null, tool_request: null, language_style: 'english', reason_code: 'INVALID_TEST_DECISION',
  }), /Tool actions require a tool request/);

  const context = new ContextBudgetService(20, 3).bound({
    summary: 'A'.repeat(100), recentTurns: [
      { role: 'customer', content: 'old' }, { role: 'assistant', content: 'middle' }, { role: 'customer', content: 'latest' },
    ],
  });
  assert.ok(context.recentTurns.length <= 3);
  assert.ok(context.tokenEstimate <= 20);

  const catalog = new AgentToolCatalog().register({ definition, execute: async () => ({}) });
  assert.equal(catalog.list().length, 1);
  assert.throws(() => catalog.register({ definition, execute: async () => ({}) }), /AGENT_TOOL_DUPLICATE/);
  const authorization = new ToolAuthorizationService();
  assert.equal((await authorization.authorize(definition, {
    tenantId: '00000000-0000-4000-8000-000000000002', conversationId: id, operationId: id, requestId: 'test',
    channel: 'web', role: 'customer', mode: 'agent_v2', conversationState: 'bot_active',
  })).allowed, true);
  assert.equal((await authorization.authorize(definition, {
    tenantId: '00000000-0000-4000-8000-000000000002', conversationId: id, operationId: id, requestId: 'test',
    channel: 'whatsapp', role: 'customer', mode: 'agent_v2', conversationState: 'bot_active',
  })).reasonCode, 'CHANNEL_NOT_ALLOWED');

  const executor = new AgentRuntimeService(async () => ({ turn: {}, references: [], generation: {}, attempts: [] }));
  assert.equal(executor.mode('agent_v2'), 'agent_v2');
  await executor.execute({ tenantId: id, conversationId: id, operationId: id, message: 'hello', locale: 'en', channel: 'web', role: 'customer', requestId: 'test', brandName: 'Test', conversationContext: {}, retention: new Date() });
  console.log('Agent runtime foundation verified: versioned contracts, bounded context, tool catalog/authorization, and compatibility façade.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
