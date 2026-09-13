import type { GroundedGenerationRequest } from '@ai-saas/shared';
import { routeGenerationRequest } from '../../generation/model-router.js';
import type { AgentModelPurpose } from './model-purpose.js';
import type { ModelRoute } from '../../generation/generation.types.js';

export type AgentModelRoutingDecision = {
  purpose: AgentModelPurpose;
  route: ModelRoute;
  reason: string;
};

export class AgentModelRoutingPolicy {
  decide(purpose: AgentModelPurpose, input?: { request?: GroundedGenerationRequest; complexity?: 'low' | 'normal' | 'high' }): AgentModelRoutingDecision {
    if (purpose === 'grounded_composition' || purpose === 'repair') {
      if (!input?.request) return { purpose, route: purpose === 'repair' ? 'fallback' : 'primary', reason: 'missing_grounded_request' };
      const routed = routeGenerationRequest(input.request);
      return { purpose, route: purpose === 'repair' ? 'fallback' : routed.route, reason: purpose === 'repair' ? 'bounded_repair' : routed.reason };
    }
    if (input?.complexity === 'high') return { purpose, route: 'complex', reason: 'high_complexity' };
    if (input?.complexity === 'low') return { purpose, route: 'primary', reason: 'low_complexity' };
    return { purpose, route: 'primary', reason: 'ordinary_agent_step' };
  }
}
