import { groundedResponseSchema, noEvidenceMessage, type GroundedGenerationRequest, type GroundedResponse } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { createGenerationProvider } from './generation.provider.js';
import { finalizeGeneratedResponse, safeGenerationFallback } from './generation.validation.js';
import { routeGenerationRequest } from './model-router.js';
import { GenerationProviderError, type GenerationProvider, type GenerationResult, type GenerationServiceResponse, type GenerationStatus, type ProviderAttempt } from './generation.types.js';
import { UsageService } from '../usage/usage.service.js';
import { diagnosticLog } from '../../utils/diagnostic-log.js';
import { evaluateResponseQuality, qualityRepairInstruction } from './response-quality.js';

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
  const request = prepared?.request;
  if (!request) throw new Error('GROUNDED_REQUEST_MISSING');
  const preview = prepared?.preview || groundedResponseSchema.parse({
    template_version: '4.3.0', state: 'no_evidence', answer: noEvidenceMessage(request.locale), product_cards: [], citations: [],
    fallback: { code: 'NO_EVIDENCE', message: noEvidenceMessage(request.locale), handoff: true }, handoff: true,
  });
  if (shouldSkipGeneration(request.state) || ((request.answer_type === 'warranty' || request.answer_type === 'support') && preview.state === 'partially_supported')) return { result: skippedResponse(preview, started), attempts: [] };
  const routing = routeGenerationRequest(prepared.request);
  try {
    const generated = await provider.generate(prepared.request, routing.route);
    let response: GroundedResponse = prepared.preview;
    let status: GenerationStatus = generated.fallbackModelUsed ? 'fallback' : 'completed';
    let reason: string | null = generated.fallbackModelUsed ? 'FALLBACK_MODEL_USED' : null;
    let repairAttempts: ProviderAttempt[] = [];
    let repairResult: GenerationResult | null = null;
    let validationRejectionReason: string | null = null;
    let qualityRejectionReason: string | null = null;
    let responseWasGenerated = false;
    try {
      response = finalizeGeneratedResponse(generated.output, prepared.request, prepared.preview);
      responseWasGenerated = true;
    } catch (error) {
      const initialReason = rejectionCode(error);
      validationRejectionReason = initialReason;
      if (generated.provider === 'openrouter') {
        try {
          repairResult = await provider.generate(prepared.request, routing.route, { repairInstruction: 'The previous answer failed a safety validation. Repair it now: return only the required JSON schema, answer the user directly and naturally, cite only allowed evidence, preserve all deterministic fields, and remove every unsupported URL, number, product code, availability claim, or invented fact. Do not explain the repair.' });
          repairAttempts = (repairResult.attemptRecords || []).map((attempt) => ({ ...attempt }));
          response = finalizeGeneratedResponse(repairResult.output, prepared.request, prepared.preview);
          responseWasGenerated = true;
          status = repairResult.fallbackModelUsed ? 'fallback' : 'completed';
          reason = 'OUTPUT_REPAIRED';
        } catch (repairError) {
          repairAttempts = repairResult?.attemptRecords?.map((attempt) => ({ ...attempt })) || (repairError instanceof GenerationProviderError ? repairError.attemptRecords : []);
          // Preserve the verified fallback if repair itself is unavailable or invalid.
        }
      }
      if (!responseWasGenerated) {
        response = safeGenerationFallback(prepared.preview, 'INVALID_GENERATED_OUTPUT', prepared.request.answer_type, prepared.request.resolution_context, prepared.request.locale, prepared.request.channel);
        status = 'invalid_output';
        reason = initialReason;
      }
    }
    if (responseWasGenerated || !validationRejectionReason) {
      const quality = evaluateResponseQuality(prepared.request, response);
      diagnosticLog('response_quality_evaluated', { answer_type: prepared.request.answer_type, state: prepared.request.state, resolution_outcome: prepared.request.resolution_context?.outcome || null, decision: quality.decision, score: quality.score, failure_codes: quality.failure_codes, checks: JSON.stringify(quality.checks) });
      if (quality.decision === 'repair') {
        qualityRejectionReason = quality.failure_codes.join('|') || 'OUTPUT_QUALITY_REJECTED';
        // A single provider repair is shared by schema/safety and semantic
        // quality failures. Deterministic providers fall back safely.
        if (generated.provider === 'openrouter' && !repairResult && repairAttempts.length === 0) {
          try {
            repairResult = await provider.generate(prepared.request, routing.route, { repairInstruction: qualityRepairInstruction(quality) });
            repairAttempts = (repairResult.attemptRecords || []).map((attempt) => ({ ...attempt }));
            response = finalizeGeneratedResponse(repairResult.output, prepared.request, prepared.preview);
            const repairedQuality = evaluateResponseQuality(prepared.request, response);
            diagnosticLog('response_quality_repair_evaluated', { answer_type: prepared.request.answer_type, state: prepared.request.state, resolution_outcome: prepared.request.resolution_context?.outcome || null, decision: repairedQuality.decision, score: repairedQuality.score, failure_codes: repairedQuality.failure_codes, checks: JSON.stringify(repairedQuality.checks) });
            if (repairedQuality.decision === 'pass') {
              responseWasGenerated = true;
              status = repairResult.fallbackModelUsed ? 'fallback' : 'completed';
              reason = 'OUTPUT_QUALITY_REPAIRED';
            } else {
              response = safeGenerationFallback(prepared.preview, 'INVALID_GENERATED_OUTPUT', prepared.request.answer_type, prepared.request.resolution_context, prepared.request.locale, prepared.request.channel);
              status = 'invalid_output';
              reason = 'OUTPUT_QUALITY_REJECTED';
              qualityRejectionReason = repairedQuality.failure_codes.join('|') || qualityRejectionReason;
            }
          } catch (repairError) {
            repairAttempts = repairResult?.attemptRecords?.map((attempt) => ({ ...attempt })) || (repairError instanceof GenerationProviderError ? repairError.attemptRecords : []);
            response = safeGenerationFallback(prepared.preview, 'INVALID_GENERATED_OUTPUT', prepared.request.answer_type, prepared.request.resolution_context, prepared.request.locale, prepared.request.channel);
            status = 'invalid_output';
            reason = 'OUTPUT_QUALITY_REJECTED';
          }
        } else {
          response = safeGenerationFallback(prepared.preview, 'INVALID_GENERATED_OUTPUT', prepared.request.answer_type, prepared.request.resolution_context, prepared.request.locale, prepared.request.channel);
          status = 'invalid_output';
          reason = 'OUTPUT_QUALITY_REJECTED';
        }
      }
    }
    const attempts = [...(generated.attemptRecords || []).map((attempt) => ({ ...attempt }))];
    if (repairAttempts?.length) attempts.push(...repairAttempts);
    if (repairAttempts.length && generated.attemptRecords?.length) {
      const firstIndex = generated.attemptRecords.length - 1;
      attempts[firstIndex] = { ...attempts[firstIndex], status: 'invalid_output', failureCode: validationRejectionReason || qualityRejectionReason };
    }
    if (attempts.length) attempts[attempts.length - 1] = { ...attempts[attempts.length - 1], status, failureCode: reason };
    const repairPromptTokens = repairResult?.promptTokens || repairAttempts.reduce((sum, attempt) => sum + (attempt.promptTokens || 0), 0);
    const repairCompletionTokens = repairResult?.completionTokens || repairAttempts.reduce((sum, attempt) => sum + (attempt.completionTokens || 0), 0);
    const repairTotalTokens = repairResult?.totalTokens || repairAttempts.reduce((sum, attempt) => sum + (attempt.totalTokens || 0), 0);
    const repairLatency = repairResult?.latencyMs || repairAttempts.reduce((sum, attempt) => sum + attempt.latencyMs, 0);
    const effective = repairResult || generated;
    return { result: {
      response,
      generation: {
        status, provider: effective.provider, model: effective.model, route: effective.requestedRoute,
        routing_reason: routing.reason, provider_request_id: effective.providerRequestId,
        prompt_tokens: generated.promptTokens + repairPromptTokens, completion_tokens: generated.completionTokens + repairCompletionTokens, total_tokens: generated.totalTokens + repairTotalTokens,
        generation_latency_ms: generated.latencyMs + repairLatency, end_to_end_latency_ms: Math.round(performance.now() - started),
        attempts: attempts.length, fallback_model_used: generated.fallbackModelUsed || Boolean(repairResult?.fallbackModelUsed), reason,
      },
    }, attempts };
  } catch (error) {
    const reason = error instanceof GenerationProviderError ? error.code : 'GENERATION_FAILED';
    diagnosticLog('generation_provider_failed',{answer_type:prepared.request.answer_type,state:prepared.request.state,resolution_outcome:prepared.request.resolution_context?.outcome||null,route:routing.route,reason,attempts:error instanceof GenerationProviderError?error.attempts:0,evidence_count:prepared.request.evidence_references.length});
    const fallbackReason = ['INVALID_JSON', 'INVALID_STRUCTURED_OUTPUT'].includes(reason) ? 'INVALID_GENERATED_OUTPUT' : 'PROVIDER_UNAVAILABLE';
    return { result: {
      response: safeGenerationFallback(prepared.preview, fallbackReason, prepared.request.answer_type, prepared.request.resolution_context, prepared.request.locale, prepared.request.channel),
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
