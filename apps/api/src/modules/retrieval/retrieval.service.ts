import { localeLanguage } from '@ai-saas/shared';
import { env } from '../../config/env.js';

export type RetrievalSearchInput = {
  query: string;
  limit?: number;
  filters?: { knowledge_kind?: string; category?: string; source?: string; language?: string; availability?: string };
  exact_match?: boolean;
  strategy?: 'hybrid' | 'reranked';
};

export class RetrievalServiceError extends Error {
  constructor(public readonly statusCode: number, message: string) { super(message); }
}

export class RetrievalService {
  static async search(tenantId: string, input: RetrievalSearchInput, requestId: string) {
    if (!env.RAG_INTERNAL_API_KEY) throw new RetrievalServiceError(503, 'Retrieval service is unavailable.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(`${env.RAG_URL}/v1/retrieval/search`, {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json',
          'X-Internal-API-Key': env.RAG_INTERNAL_API_KEY, 'X-Tenant-ID': tenantId, 'X-Request-ID': requestId },
        body: JSON.stringify(input),
      });
      const body = await response.json().catch(() => null) as { error?: string; code?: string } | Record<string, unknown> | null;
      if (!response.ok) throw new RetrievalServiceError(response.status === 429 ? 429 : 503,
        response.status === 429 ? 'Retrieval rate limit exceeded.' : 'Retrieval service is unavailable.');
      return body;
    } catch (error) {
      if (error instanceof RetrievalServiceError) throw error;
      throw new RetrievalServiceError(503, 'Retrieval service is unavailable.');
    } finally { clearTimeout(timer); }
  }

  static async prepare(tenantId: string, input: { query: string; retrievalQuery?: string; answerType?: import('@ai-saas/shared').GroundedGenerationRequest['answer_type']; requestScope?: import('@ai-saas/shared').GroundedGenerationRequest['request_scope']; productMentions?: string[]; responseStyle?: import('@ai-saas/shared').GroundedGenerationRequest['response_style']; channel: 'playground' | 'web' | 'whatsapp'; locale: string; brandName?: string; conversationContext?: import('@ai-saas/shared').GroundedGenerationRequest['conversation_context'] }, requestId: string) {
    const language=localeLanguage(input.locale);const query=input.retrievalQuery || input.query;
    // `prepare` is passed into conversation handlers as a callback. Keep the
    // lookup explicitly bound to the class so that callback invocation cannot
    // lose the static method receiver and turn a valid retrieval into a
    // generic availability failure.
    let result = await RetrievalService.search(tenantId, { query, limit: 3, filters:{language}, exact_match: true, strategy: 'reranked' }, requestId) as { results?: unknown[] };
    if(!(result.results||[]).length&&language!=='en')result=await RetrievalService.search(tenantId,{query,limit:3,exact_match:true,strategy:'reranked'},requestId) as {results?:unknown[]};
    const { buildGroundedContract } = await import('@ai-saas/shared');
    return buildGroundedContract({ query: input.query, answerType: input.answerType, requestScope: input.requestScope, productMentions: input.productMentions, responseStyle: input.responseStyle, channel: input.channel, locale: input.locale, brandName: input.brandName,
      conversationContext: input.conversationContext, tenantId, evidence: result.results || [] });
  }
}
