import type { AgentExecutionContext, AgentToolAuthorization } from '../domain/agent-types.js';
import type { AgentToolDefinition } from '@ai-saas/shared';

export type AgentEntitlementChecker = (tenantId: string, entitlement: string) => Promise<boolean>;

/** Pure runtime gate. Data ownership and customer authorization remain in the tool service. */
export class ToolAuthorizationService {
  constructor(private readonly hasEntitlement: AgentEntitlementChecker = async () => true) {}

  async authorize(definition: AgentToolDefinition, context: AgentExecutionContext): Promise<AgentToolAuthorization> {
    if (!definition.allowed_channels.includes(context.channel)) {
      return { allowed: false, reasonCode: 'CHANNEL_NOT_ALLOWED', definition };
    }
    if (!definition.allowed_states.includes('any') && !definition.allowed_states.includes(context.conversationState)) {
      return { allowed: false, reasonCode: 'CONVERSATION_STATE_NOT_ALLOWED', definition };
    }
    if (definition.required_entitlement && !(await this.hasEntitlement(context.tenantId, definition.required_entitlement))) {
      return { allowed: false, reasonCode: 'FEATURE_NOT_INCLUDED', definition };
    }
    return { allowed: true, reasonCode: 'TOOL_AUTHORIZED', definition };
  }
}
