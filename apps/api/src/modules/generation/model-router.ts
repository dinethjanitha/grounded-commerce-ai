import type { GroundedGenerationRequest } from '@ai-saas/shared';
import type { ModelRoute } from './generation.types.js';

export interface ModelRoutingDecision { route: ModelRoute; reason: string }

const comparisonPattern = /\b(compare|comparison|versus|vs\.?|difference|better|best between|pros? and cons?)\b/i;
const depthPattern = /\b(explain|detail|why|how does|walk me through|in depth)\b/i;

export function routeGenerationRequest(request: GroundedGenerationRequest): ModelRoutingDecision {
  const kinds = new Set(request.evidence_references.map((reference) => reference.source_type));
  const productCount = request.evidence_references.filter((reference) => reference.source_type === 'product').length;
  if (kinds.has('policy') || kinds.has('article')) return { route: 'complex', reason: 'policy_or_article_evidence' };
  if (comparisonPattern.test(request.user_query) || productCount > 1) return { route: 'complex', reason: 'comparison_or_multi_product' };
  if (request.evidence_references.length >= 3 || request.user_query.length > 300) return { route: 'complex', reason: 'multi_source_or_long_query' };
  if (depthPattern.test(request.user_query)) return { route: 'complex', reason: 'requested_explanation_depth' };
  return { route: 'primary', reason: 'ordinary_product_or_faq' };
}
