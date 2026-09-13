import { groundedResponseSchema, type GroundedGenerationRequest, type GroundedResponse } from '@ai-saas/shared';
import { createGenerationProvider } from '../../generation/generation.provider.js';
import { executePreparedResponse } from '../../generation/generation.service.js';
import type { GenerationProvider, GenerationOperationalMetadata, ProviderAttempt } from '../../generation/generation.types.js';

export type AgentResponseComposition = {
  response: GroundedResponse;
  generation: GenerationOperationalMetadata;
  attempts: ProviderAttempt[];
  repaired: boolean;
};

/**
 * Agent-facing composition boundary. The model supplies wording only; the
 * existing grounded generation service owns evidence, product-card, citation,
 * URL, numeric, language and fallback validation (with at most one repair).
 */
export class AgentResponseComposer {
  constructor(private readonly provider: GenerationProvider = createGenerationProvider()) {}

  async compose(request: GroundedGenerationRequest, preview: GroundedResponse, started = performance.now()): Promise<AgentResponseComposition> {
    const prepared = { request, preview };
    const execution = await executePreparedResponse(prepared, this.provider, started);
    const response = groundedResponseSchema.parse(execution.result.response);
    const repaired = execution.attempts.some((attempt) => attempt.failureCode === 'OUTPUT_REPAIRED' || attempt.failureCode === 'OUTPUT_QUALITY_REPAIRED');
    return { response, generation: execution.result.generation, attempts: execution.attempts, repaired };
  }
}
