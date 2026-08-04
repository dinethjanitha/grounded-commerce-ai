import type { GroundedGenerationRequest, GroundedResponse } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { createGenerationProvider } from './generation.provider.js';
import { finalizeGeneratedResponse, safeGenerationFallback } from './generation.validation.js';
import { routeGenerationRequest } from './model-router.js';
import { GenerationProviderError, type GenerationProvider, type GenerationServiceResponse, type GenerationStatus } from './generation.types.js';

const skipStates = new Set(['no_evidence', 'conflicting_evidence', 'human_handoff', 'unsafe_product_data']);
export function shouldSkipGeneration(state: string) { return skipStates.has(state); }

function skippedResponse(preview: GroundedResponse, started: number): GenerationServiceResponse {
  return {
    response: preview,
    generation: {
      status: 'skipped', provider: 'none', model: null, route: null, routing_reason: `deterministic_${preview.state}`,
      provider_request_id: null, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
      generation_latency_ms: 0, end_to_end_latency_ms: Math.round(performance.now() - started), attempts: 0,
      fallback_model_used: false, reason: preview.fallback?.code || preview.state.toUpperCase(),
    },
  };
}

export async function generatePreparedResponse(
  prepared: { request: GroundedGenerationRequest; preview: GroundedResponse },
  provider: GenerationProvider,
  started = performance.now(),
): Promise<GenerationServiceResponse> {
  if (shouldSkipGeneration(prepared.request.state)) return skippedResponse(prepared.preview, started);
  const routing = routeGenerationRequest(prepared.request);
  try {
    const generated = await provider.generate(prepared.request, routing.route);
    let response: GroundedResponse;
    let status: GenerationStatus = generated.fallbackModelUsed ? 'fallback' : 'completed';
    let reason: string | null = generated.fallbackModelUsed ? 'FALLBACK_MODEL_USED' : null;
    try {
      response = finalizeGeneratedResponse(generated.output, prepared.request, prepared.preview);
    } catch {
      response = safeGenerationFallback(prepared.preview);
      status = 'invalid_output';
      reason = 'GENERATED_OUTPUT_REJECTED';
    }
    return {
      response,
      generation: {
        status, provider: generated.provider, model: generated.model, route: generated.requestedRoute,
        routing_reason: routing.reason, provider_request_id: generated.providerRequestId,
        prompt_tokens: generated.promptTokens, completion_tokens: generated.completionTokens, total_tokens: generated.totalTokens,
        generation_latency_ms: generated.latencyMs, end_to_end_latency_ms: Math.round(performance.now() - started),
        attempts: generated.attempts, fallback_model_used: generated.fallbackModelUsed, reason,
      },
    };
  } catch (error) {
    const reason = error instanceof GenerationProviderError ? error.code : 'GENERATION_FAILED';
    return {
      response: safeGenerationFallback(prepared.preview),
      generation: {
        status: 'provider_error', provider: env.GENERATION_PROVIDER, model: null, route: routing.route,
        routing_reason: routing.reason, provider_request_id: null, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
        generation_latency_ms: 0, end_to_end_latency_ms: Math.round(performance.now() - started), attempts: error instanceof GenerationProviderError ? error.attempts : 0,
        fallback_model_used: error instanceof GenerationProviderError ? error.fallbackModelUsed : false, reason,
      },
    };
  }
}

export class GenerationService {
  static async respond(
    tenantId: string,
    input: { query: string; channel: 'web' | 'whatsapp'; locale: string; brandName?: string },
    requestId: string,
  ): Promise<GenerationServiceResponse> {
    const started = performance.now();
    const prepared = await RetrievalService.prepare(tenantId, input, requestId);
    return generatePreparedResponse(prepared, createGenerationProvider(), started);
  }
}
