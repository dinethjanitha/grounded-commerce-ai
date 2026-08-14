import type { GroundedGenerationRequest, GroundedResponse } from '@ai-saas/shared';

export type ModelRoute = 'primary' | 'complex' | 'fallback';
export type GenerationStatus = 'completed' | 'skipped' | 'fallback' | 'invalid_output' | 'provider_error';

export interface ProviderAttempt {
  attemptNumber: number;
  provider: string;
  model: string | null;
  providerRequestId: string | null;
  status: GenerationStatus;
  failureCode: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  providerCost: string | null;
  latencyMs: number;
  fallbackModelUsed: boolean;
}

export interface GenerationResult {
  output: GroundedResponse;
  provider: string;
  model: string;
  requestedRoute: ModelRoute;
  providerRequestId: string | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  attempts: number;
  fallbackModelUsed: boolean;
  providerCost: string | null;
  attemptRecords: ProviderAttempt[];
}

export interface GenerationProvider {
  generate(request: GroundedGenerationRequest, route: ModelRoute, options?: { repairInstruction?: string }): Promise<GenerationResult>;
}

export class GenerationProviderError extends Error {
  attempts = 0;
  fallbackModelUsed = false;
  attemptRecords: ProviderAttempt[] = [];

  constructor(
    public readonly code: string,
    public readonly retryable: boolean,
    public readonly statusCode: number | null = null,
  ) {
    super(code);
    this.name = 'GenerationProviderError';
  }
}

export interface GenerationOperationalMetadata {
  status: GenerationStatus;
  provider: string;
  model: string | null;
  route: ModelRoute | null;
  routing_reason: string;
  provider_request_id: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  generation_latency_ms: number;
  end_to_end_latency_ms: number;
  attempts: number;
  fallback_model_used: boolean;
  reason: string | null;
}

export interface GenerationServiceResponse {
  response: GroundedResponse;
  generation: GenerationOperationalMetadata;
}
