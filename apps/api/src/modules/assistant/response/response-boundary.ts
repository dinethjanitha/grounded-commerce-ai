import { agentResponseDraftSchema, type AgentResponseDraft } from '@ai-saas/shared';

export class AgentResponseBoundary {
  validate(draft: AgentResponseDraft) {
    return agentResponseDraftSchema.parse(draft);
  }
}
