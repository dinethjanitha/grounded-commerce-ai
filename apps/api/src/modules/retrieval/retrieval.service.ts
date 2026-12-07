import { localeLanguage } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { diagnosticError, diagnosticLog } from '../../utils/diagnostic-log.js';

export type RetrievalSearchInput = {
  query: string;
  limit?: number;
  filters?: { knowledge_kind?: string; category?: string; brand?: string; source?: string; language?: string; availability?: string };
  exact_match?: boolean;
  strategy?: 'hybrid' | 'reranked';
};

export class RetrievalServiceError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly code = 'RETRIEVAL_UNAVAILABLE', public readonly retryable = false) { super(message); }
}

export class RetrievalService {
  private static consecutiveFailures = 0;
  private static circuitOpenedAt: number | null = null;
  private static lastSuccessAt: number | null = null;
  private static lastFailureCode: string | null = null;
  private static readonly failureThreshold = 3;
  private static readonly circuitCooldownMs = 10_000;

  static health() {
    const now = Date.now();
    const open = this.circuitOpenedAt !== null && now - this.circuitOpenedAt < this.circuitCooldownMs;
    return {
      status: !env.RAG_INTERNAL_API_KEY ? 'unavailable' : open ? 'degraded' : 'ok',
      circuit: open ? 'open' : 'closed',
      consecutive_failures: this.consecutiveFailures,
      last_success_at: this.lastSuccessAt ? new Date(this.lastSuccessAt).toISOString() : null,
      last_failure_code: this.lastFailureCode,
    } as const;
  }

  private static recordSuccess() {
    this.consecutiveFailures = 0;
    this.circuitOpenedAt = null;
    this.lastSuccessAt = Date.now();
    this.lastFailureCode = null;
  }

  private static recordFailure(error: RetrievalServiceError) {
    if (!error.retryable) return;
    this.consecutiveFailures += 1;
    this.lastFailureCode = error.code;
    if (this.consecutiveFailures >= this.failureThreshold) this.circuitOpenedAt = Date.now();
  }

  static async search(tenantId: string, input: RetrievalSearchInput, requestId: string) {
    if (!env.RAG_INTERNAL_API_KEY) throw new RetrievalServiceError(503, 'Retrieval service is unavailable.', 'RAG_NOT_CONFIGURED');
    const health = this.health();
    if (health.circuit === 'open') {
      diagnosticLog('retrieval_circuit_open', { tenant_id: tenantId, request_id: requestId, failure_code: health.last_failure_code, consecutive_failures: health.consecutive_failures });
      throw new RetrievalServiceError(503, 'Retrieval service is temporarily unavailable.', 'RAG_CIRCUIT_OPEN', true);
    }
    const maxAttempts = 2;
    let lastError: RetrievalServiceError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const started = performance.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7_000);
      try {
        const response = await fetch(`${env.RAG_URL}/v1/retrieval/search`, {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json',
            'X-Internal-API-Key': env.RAG_INTERNAL_API_KEY, 'X-Tenant-ID': tenantId, 'X-Request-ID': requestId },
          body: JSON.stringify(input),
        });
        const body = await response.json().catch(() => null) as { error?: string; code?: string } | Record<string, unknown> | null;
        const results = body && typeof body === 'object' && Array.isArray((body as Record<string, unknown>).results) ? (body as Record<string, unknown>).results as Array<Record<string, unknown>> : [];
        diagnosticLog('retrieval_response',{tenant_id:tenantId,request_id:requestId,attempt,status_code:response.status,result_count:results.length,latency_ms:Math.round(performance.now()-started),malformed_hierarchy_count:results.filter((item)=>!Array.isArray(item.hierarchy)).length,malformed_source_location_count:results.filter((item)=>!item.source_location||typeof item.source_location!=='object'||Array.isArray(item.source_location)).length});
        if (!response.ok) {
          const rateLimited = response.status === 429;
          const retryable = rateLimited || response.status === 408 || response.status >= 500;
          throw new RetrievalServiceError(rateLimited ? 429 : 503,
            rateLimited ? 'Retrieval rate limit exceeded.' : 'Retrieval service is unavailable.',
            typeof body?.code === 'string' ? body.code : rateLimited ? 'RAG_RATE_LIMITED' : 'RAG_UPSTREAM_ERROR', retryable);
        }
        if (!body || typeof body !== 'object' || !Array.isArray((body as Record<string, unknown>).results)) {
          throw new RetrievalServiceError(503, 'Retrieval returned an invalid response.', 'RAG_MALFORMED_RESPONSE', true);
        }
        this.recordSuccess();
        return body;
      } catch (error) {
        const normalized = error instanceof RetrievalServiceError
          ? error
          : new RetrievalServiceError(503, error instanceof Error && error.name === 'AbortError' ? 'Retrieval request timed out.' : 'Retrieval service is unavailable.', error instanceof Error && error.name === 'AbortError' ? 'RAG_TIMEOUT' : 'RAG_REQUEST_FAILED', true);
        lastError = normalized;
        this.recordFailure(normalized);
        diagnosticLog('retrieval_failed',{tenant_id:tenantId,request_id:requestId,attempt,latency_ms:Math.round(performance.now()-started),...diagnosticError(normalized),retrieval_code:normalized.code,retryable:normalized.retryable} as any);
        if (!normalized.retryable || attempt === maxAttempts) throw normalized;
        const backoffMs = Math.min(1_000, 100 * (2 ** (attempt - 1)));
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      } finally { clearTimeout(timer); }
    }
    throw lastError || new RetrievalServiceError(503, 'Retrieval service is unavailable.', 'RAG_REQUEST_FAILED', true);
  }

  static async searchWithFallbacks(
    tenantId: string,
    input: {
      query: string;
      originalQuery?: string;
      locale: string;
      answerType?: string;
      lookupMode?: 'specific' | 'collection' | 'recommendation';
      knowledgeKind?: string;
      limit?: number;
    },
    requestId: string,
  ): Promise<unknown[]> {
    const language = localeLanguage(input.locale);
    const query = input.query;
    const originalQuery = (input.originalQuery || input.query).trim();
    const lookupMode = input.lookupMode || (query.includes('catalog available options') ? 'collection' : 'specific');
    const limit = input.limit ?? (lookupMode === 'collection' ? 10 : 5);
    const kindFilter = input.knowledgeKind ? { knowledge_kind: input.knowledgeKind } : {};

    diagnosticLog('retrieval_query_selected', {
      tenant_id: tenantId,
      request_id: requestId,
      canonical_query: query.slice(0, 500),
      has_distinct_original_query: originalQuery !== query,
    });

    let result: { results?: unknown[] };
    let filteredFailure: RetrievalServiceError | null = null;
    try {
      result = await RetrievalService.search(tenantId, {
        query,
        limit,
        filters: { language, ...kindFilter },
        exact_match: false,
        strategy: 'reranked',
      }, requestId) as { results?: unknown[] };
    } catch (error) {
      filteredFailure = error instanceof RetrievalServiceError ? error : new RetrievalServiceError(503, 'Retrieval service is unavailable.', 'RAG_FILTERED_REQUEST_FAILED', true);
      result = { results: [] };
      diagnosticLog('retrieval_language_filter_fallback', { tenant_id: tenantId, request_id: requestId, language, code: filteredFailure.code });
    }

    if (!(result.results || []).length) {
      try {
        result = await RetrievalService.search(tenantId, {
          query,
          limit,
          filters: input.knowledgeKind ? kindFilter : undefined,
          exact_match: false,
          strategy: 'reranked',
        }, requestId) as { results?: unknown[] };
      } catch (error) {
        if (filteredFailure) throw error;
        throw error;
      }
    }

    if (!(result.results || []).length && originalQuery && originalQuery !== query) {
      diagnosticLog('retrieval_original_query_fallback', { tenant_id: tenantId, request_id: requestId, query: originalQuery.slice(0, 500) });
      result = await RetrievalService.search(tenantId, {
        query: originalQuery,
        limit,
        filters: input.knowledgeKind ? kindFilter : undefined,
        exact_match: false,
        strategy: 'hybrid',
      }, requestId) as { results?: unknown[] };
    }

    const results = result.results || [];
    const policyAnswer = input.answerType === 'warranty' || input.answerType === 'support';
    return policyAnswer
      ? results.map((item, index) => ({ item, index })).sort((left, right) => {
        const sourceRank = (value: unknown) => {
          const source = value && typeof value === 'object' ? String((value as Record<string, unknown>).chunk_type || '') : '';
          return source === 'policy' ? 0 : source === 'faq' ? 1 : source === 'article' ? 2 : 3;
        };
        return sourceRank(left.item) - sourceRank(right.item) || left.index - right.index;
      }).map(({ item }) => item)
      : results;
  }

  static async prepare(tenantId: string, input: { query: string; retrievalQuery?: string; answerType?: import('@ai-saas/shared').GroundedGenerationRequest['answer_type']; requestScope?: import('@ai-saas/shared').GroundedGenerationRequest['request_scope']; productMentions?: string[]; lookupMode?: import('@ai-saas/shared').AssistantIntentDecision['lookup_mode']; entityType?: import('@ai-saas/shared').AssistantIntentDecision['entity_type']; responseStyle?: import('@ai-saas/shared').GroundedGenerationRequest['response_style']; channel: 'playground' | 'web' | 'whatsapp'; locale: string; brandName?: string; conversationContext?: import('@ai-saas/shared').GroundedGenerationRequest['conversation_context']; conversationPlan?: import('@ai-saas/shared').GroundedGenerationRequest['conversation_plan'] }, requestId: string) {
    const query = input.retrievalQuery || input.query;
    const lookupMode = input.lookupMode || (query.includes('catalog available options') ? 'collection' : 'specific');
    const entityType = input.entityType || (lookupMode === 'collection' ? 'brand' : 'unknown');
    const rankedResults = await RetrievalService.searchWithFallbacks(tenantId, {
      query,
      originalQuery: input.query,
      locale: input.locale,
      answerType: input.answerType,
      lookupMode,
    }, requestId);
    const { buildGroundedContract } = await import('@ai-saas/shared');
    return buildGroundedContract({ query: input.query, answerType: input.answerType, requestScope: input.requestScope, productMentions: input.productMentions, lookupMode, entityType, responseStyle: input.responseStyle, channel: input.channel, locale: input.locale, brandName: input.brandName,
      conversationContext: input.conversationContext, conversationPlan: input.conversationPlan, tenantId, evidence: rankedResults });
  }
}
