import { agentToolDefinitionSchema, type AgentToolDefinition } from '@ai-saas/shared';

const base = {
  contract_version: 'agent-runtime-v1' as const,
  version: 'v1',
  required_entitlement: null,
  allowed_channels: ['playground', 'web', 'whatsapp'] as const,
  allowed_states: ['bot_active'] as const,
};

export const defaultAgentToolDefinitions: readonly AgentToolDefinition[] = [
  agentToolDefinitionSchema.parse({ ...base, name: 'knowledge.search', risk: 'read_public', requires_confirmation: false, timeout_ms: 15_000 }),
  agentToolDefinitionSchema.parse({ ...base, name: 'catalog.search', risk: 'read_public', requires_confirmation: false, timeout_ms: 15_000 }),
  agentToolDefinitionSchema.parse({ ...base, name: 'products.compare', risk: 'read_public', requires_confirmation: false, timeout_ms: 15_000 }),
  agentToolDefinitionSchema.parse({ ...base, name: 'handoff.check_availability', risk: 'read_public', requires_confirmation: false, timeout_ms: 2_000 }),
  agentToolDefinitionSchema.parse({ ...base, name: 'handoff.request', risk: 'write_reversible', requires_confirmation: false, timeout_ms: 3_000 }),
];
