const assert = require('node:assert/strict');
const { agentRuntimeContractVersion } = require('@ai-saas/shared');
const { runBoundedAgentGraph } = require('../dist/modules/assistant/runtime/graph/bounded-agent.graph.js');
const { AgentToolGateway } = require('../dist/modules/assistant/tools/agent-tool-gateway.js');
const { AgentToolCatalog } = require('../dist/modules/assistant/tools/agent-tool-catalog.js');
const { ToolAuthorizationService } = require('../dist/modules/assistant/policy/tool-authorization.service.js');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const context = {
  contract_version: agentRuntimeContractVersion,
  memory: { authority: 'untrusted_data', source: 'conversation_memory', data: { recent_turns: [] } },
  customer_context: { authority: 'context_only', source: 'customer_context', data: {} },
  verified_entities: { authority: 'context_only', source: 'verified_entities', data: {} },
  tenant_policy: { authority: 'context_only', source: 'tenant_policy', data: {} },
  platform_constraints: { authority: 'authoritative', source: 'platform_constraints', data: { safety_note: 'server authority' } },
  token_estimate: 1,
};
const execution = { tenantId: id(2), conversationId: id(3), operationId: id(4), requestId: 'test', channel: 'web', role: 'customer', mode: 'agent_v2', conversationState: 'bot_active' };
const request = { contract_version: agentRuntimeContractVersion, tool_call_id: id(5), name: 'knowledge.search', version: 'v1', input: { query: 'price' }, idempotency_key: null, requires_confirmation: false };

async function graphTest() {
  let decisions = 0;
  let tools = 0;
  const result = await runBoundedAgentGraph({ runId: id(1), mode: 'agent_v2', execution, context, maxToolIterations: 2 }, {
    decide: async () => {
      decisions += 1;
      return decisions === 1
        ? { contract_version: agentRuntimeContractVersion, action: 'use_tool', goal: 'find price', confidence: 0.9, response: null, tool_request: request, language_style: 'english', reason_code: 'TEST_TOOL' }
        : { contract_version: agentRuntimeContractVersion, action: 'respond', goal: 'answer customer', confidence: 0.9, response: 'The information is ready.', tool_request: null, language_style: 'english', reason_code: 'TEST_RESPONSE' };
    },
    authorize: async () => ({ allowed: true, reasonCode: 'TOOL_AUTHORIZED' }),
    execute: async () => {
      tools += 1;
      return { contract_version: agentRuntimeContractVersion, tool_call_id: request.tool_call_id, name: request.name, version: request.version, status: 'completed', output: { evidence: [{ reference_id: 'e1' }] }, error_code: null, duration_ms: 2, authorized: true, idempotent: true, usage_attributed: true, evidence_reference_ids: ['e1'] };
    },
    observe: async () => 'decide',
    compose: async () => ({ contract_version: agentRuntimeContractVersion, content: 'The information is ready.', language_style: 'english', evidence_reference_ids: ['e1'], requires_verification: true }),
    verify: async () => ({ contract_version: agentRuntimeContractVersion, status: 'passed', reason_code: 'VERIFIED', checks: [{ name: 'test', passed: true }] }),
  });
  assert.equal(decisions, 2);
  assert.equal(tools, 1);
  assert.equal(result.toolIterations, 1);
  assert.equal(result.verification.status, 'passed');
}

async function gatewayTest() {
  const definition = { contract_version: agentRuntimeContractVersion, name: 'knowledge.search', version: 'v1', risk: 'read_public', required_entitlement: null, allowed_channels: ['web'], allowed_states: ['bot_active'], requires_confirmation: false, timeout_ms: 5000 };
  const catalog = new AgentToolCatalog().register({ definition, execute: async () => ({}) });
  const registry = { execute: async () => ({ request_id: id(6), name: 'knowledge.search', status: 'completed', output: { evidence: [{ reference_id: 'e1' }] }, error_code: null, duration_ms: 2, audit: { authorized: true, idempotent: true, usage_attributed: true } }) };
  const gateway = new AgentToolGateway(registry, new ToolAuthorizationService(), catalog);
  const allowed = await gateway.execute(request, execution);
  assert.equal(allowed.status, 'completed');
  assert.deepEqual(allowed.evidence_reference_ids, ['e1']);
  const denied = await gateway.execute(request, { ...execution, channel: 'whatsapp' });
  assert.equal(denied.status, 'denied');
  assert.equal(denied.error_code, 'CHANNEL_NOT_ALLOWED');
  const metadataMismatch = await gateway.execute({ ...request, requires_confirmation: true }, execution);
  assert.equal(metadataMismatch.error_code, 'TOOL_METADATA_MISMATCH');

  const writeDefinition = { ...definition, name: 'handoff.request', risk: 'write_reversible', requires_confirmation: false };
  const writeCatalog = new AgentToolCatalog().register({ definition: writeDefinition, execute: async () => ({}) });
  const writeGateway = new AgentToolGateway(registry, new ToolAuthorizationService(), writeCatalog);
  const writeResult = await writeGateway.execute({ ...request, name: 'handoff.request' }, execution);
  assert.equal(writeResult.error_code, 'IDEMPOTENCY_KEY_REQUIRED');

  const slowRegistry = { execute: async () => new Promise((resolve) => setTimeout(() => resolve({ request_id: id(7), name: 'knowledge.search', status: 'completed', output: {}, error_code: null, duration_ms: 125, audit: { authorized: true, idempotent: true, usage_attributed: true } }), 125)) };
  const timeoutCatalog = new AgentToolCatalog().register({ definition: { ...definition, timeout_ms: 100 }, execute: async () => ({}) });
  const timeoutGateway = new AgentToolGateway(slowRegistry, new ToolAuthorizationService(), timeoutCatalog);
  const timeoutResult = await timeoutGateway.execute(request, execution);
  assert.equal(timeoutResult.status, 'timeout');
  assert.equal(timeoutResult.error_code, 'TOOL_TIMEOUT');
}

Promise.all([graphTest(), gatewayTest()]).then(() => console.log('Bounded agent graph and tool gateway verified: conditional routing, bounded tool execution, authorization denial, and typed results.')).catch((error) => { console.error(error); process.exitCode = 1; });
