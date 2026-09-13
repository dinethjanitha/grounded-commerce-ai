import {
  agentContextEnvelopeSchema,
  type AgentContextEnvelope,
  type AgentJsonValue,
} from '@ai-saas/shared';
import { ConversationContextService } from '../../conversations/conversation.context.js';
import { SalesStateService, type AgentCustomerContext } from '../sales-state.service.js';
import { ContextBudgetService, type ContextTurn } from './context-budget.service.js';

type SuppliedConversationContext = {
  summary?: string | null;
  handback_memory?: string | null;
  recent_turns?: ContextTurn[];
  token_estimate?: number;
};

type ContextBuildInput = {
  tenantId: string;
  conversationId: string;
  beforeSequence: number;
  supplied?: SuppliedConversationContext | null;
  tenantPolicy?: Record<string, unknown> | null;
};

function json(value: unknown): AgentJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map(json);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50).map(([key, item]) => [key.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 64) || 'value', json(item)]));
  }
  return String(value).slice(0, 8_000);
}

function customerContextData(context: AgentCustomerContext) {
  return json({
    customer_name: context.customer_name || null,
    preferences: context.preferences || [],
    active_product: context.active_product || null,
    request_focus: context.request_focus || null,
    semantic_state: context.semantic_state || null,
    pending_alternative: context.pending_alternative || null,
  });
}

export class AgentContextBuilderService {
  constructor(private readonly budget = new ContextBudgetService()) {}

  async build(input: ContextBuildInput): Promise<AgentContextEnvelope> {
    const [persistedMemory, customerContext] = await Promise.all([
      ConversationContextService.build(input.tenantId, input.conversationId, input.beforeSequence),
      SalesStateService.getContext(input.tenantId, input.conversationId),
    ]);
    const supplied = input.supplied;
    const memory = supplied && (supplied.recent_turns !== undefined || supplied.summary !== undefined)
      ? this.budget.bound({ summary: supplied.summary || null, recentTurns: supplied.recent_turns })
      : this.budget.bound({ summary: persistedMemory.summary, recentTurns: persistedMemory.recent_turns });
    const handback = supplied?.handback_memory ?? persistedMemory.handback_memory;
    const memoryData = json({
      summary: memory.summary,
      handback_memory: handback ? handback.slice(0, 1_200) : null,
      recent_turns: memory.recentTurns,
    });
    return agentContextEnvelopeSchema.parse({
      contract_version: 'agent-runtime-v1',
      memory: { authority: 'untrusted_data', source: 'conversation_memory', data: memoryData },
      customer_context: { authority: 'context_only', source: 'customer_context', data: customerContextData(customerContext) },
      verified_entities: { authority: 'context_only', source: 'verified_entities', data: json({ active_product: customerContext.active_product || null, pending_alternative: customerContext.pending_alternative || null }) },
      tenant_policy: { authority: 'context_only', source: 'tenant_policy', data: json(input.tenantPolicy || {}) },
      platform_constraints: { authority: 'authoritative', source: 'platform_constraints', data: { safety_note: 'Only server-authorized tools and published evidence may establish business facts.' } },
      token_estimate: memory.tokenEstimate,
      cache_status: supplied && (supplied.recent_turns !== undefined || supplied.summary !== undefined) ? 'supplied' : persistedMemory.cache_status,
    });
  }
}
