import type { GroundedGenerationRequest, GroundedResponse } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { createGenerationProvider } from './generation.provider.js';
import { finalizeGeneratedResponse, safeGenerationFallback } from './generation.validation.js';
import { routeGenerationRequest } from './model-router.js';
import { GenerationProviderError, type GenerationProvider, type GenerationServiceResponse, type GenerationStatus, type ProviderAttempt } from './generation.types.js';
import { UsageService } from '../usage/usage.service.js';

const skipStates = new Set(['no_evidence', 'conflicting_evidence', 'human_handoff', 'unsafe_product_data']);
const safeRejectionCodes = new Set(['GENERATION_NOT_ALLOWED', 'DETERMINISTIC_STATE_TAMPERING', 'MODEL_PRODUCT_CARDS_REJECTED',
  'CITATIONS_REQUIRED', 'UNSAFE_ANSWER_CONTENT', 'INVENTED_URL', 'UNSUPPORTED_NUMERIC_CLAIM',
  'UNSUPPORTED_PRODUCT_CODE', 'UNSUPPORTED_AVAILABILITY_CLAIM', 'UNKNOWN_CITATION']);
export function shouldSkipGeneration(state: string) { return skipStates.has(state); }

function rejectionCode(error: unknown) {
  return error instanceof Error && safeRejectionCodes.has(error.message) ? error.message : 'GENERATED_OUTPUT_REJECTED';
}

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
  return (await executePreparedResponse(prepared, provider, started)).result;
}

export async function executePreparedResponse(
  prepared: { request: GroundedGenerationRequest; preview: GroundedResponse },
  provider: GenerationProvider,
  started = performance.now(),
): Promise<{ result: GenerationServiceResponse; attempts: ProviderAttempt[] }> {
  if (shouldSkipGeneration(prepared.request.state)) return { result: skippedResponse(prepared.preview, started), attempts: [] };
  const routing = routeGenerationRequest(prepared.request);
  try {
    const generated = await provider.generate(prepared.request, routing.route);
    let response: GroundedResponse;
    let status: GenerationStatus = generated.fallbackModelUsed ? 'fallback' : 'completed';
    let reason: string | null = generated.fallbackModelUsed ? 'FALLBACK_MODEL_USED' : null;
    try {
      response = finalizeGeneratedResponse(generated.output, prepared.request, prepared.preview);
    } catch (error) {
      response = safeGenerationFallback(prepared.preview, 'INVALID_GENERATED_OUTPUT');
      status = 'invalid_output';
      reason = rejectionCode(error);
    }
    const attempts = generated.attemptRecords || [];
    if (attempts.length) attempts[attempts.length - 1] = { ...attempts[attempts.length - 1], status, failureCode: reason };
    return { result: {
      response,
      generation: {
        status, provider: generated.provider, model: generated.model, route: generated.requestedRoute,
        routing_reason: routing.reason, provider_request_id: generated.providerRequestId,
        prompt_tokens: generated.promptTokens, completion_tokens: generated.completionTokens, total_tokens: generated.totalTokens,
        generation_latency_ms: generated.latencyMs, end_to_end_latency_ms: Math.round(performance.now() - started),
        attempts: generated.attempts, fallback_model_used: generated.fallbackModelUsed, reason,
      },
    }, attempts };
  } catch (error) {
    const reason = error instanceof GenerationProviderError ? error.code : 'GENERATION_FAILED';
    const fallbackReason = ['INVALID_JSON', 'INVALID_STRUCTURED_OUTPUT'].includes(reason) ? 'INVALID_GENERATED_OUTPUT' : 'PROVIDER_UNAVAILABLE';
    return { result: {
      response: safeGenerationFallback(prepared.preview, fallbackReason),
      generation: {
        status: 'provider_error', provider: env.GENERATION_PROVIDER, model: null, route: routing.route,
        routing_reason: routing.reason, provider_request_id: null, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0,
        generation_latency_ms: 0, end_to_end_latency_ms: Math.round(performance.now() - started), attempts: error instanceof GenerationProviderError ? error.attempts : 0,
        fallback_model_used: error instanceof GenerationProviderError ? error.fallbackModelUsed : false, reason,
      },
    }, attempts: error instanceof GenerationProviderError ? error.attemptRecords : [] };
  }
}

export class GenerationService {
  static async respond(
    tenantId: string,
    input: { query: string; channel: 'playground' | 'web' | 'whatsapp'; locale: string; brandName?: string; conversationContext?: GroundedGenerationRequest['conversation_context'] },
    requestId: string,
    operationId: string,
  ): Promise<GenerationServiceResponse> {
    const started = performance.now();
    const reservation = await UsageService.reserve(tenantId, operationId, requestId);
    try {
      const prepared = await RetrievalService.prepare(tenantId, input, requestId);
      const execution = await executePreparedResponse(prepared, createGenerationProvider(), started);
      await UsageService.complete(tenantId, reservation, execution.result.generation, execution.attempts);
      return execution.result;
    } catch (error) {
      await UsageService.fail(tenantId, reservation, 'ASSISTANT_REQUEST_FAILED').catch(() => undefined);
      throw error;
    }
  }
}
