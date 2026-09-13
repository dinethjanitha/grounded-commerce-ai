import { hasLanguageSignal, localeStyle, type GroundedGenerationRequest, type GroundedResponse } from '@ai-saas/shared';

export type ResponseQualityFailureCode =
  | 'ANSWER_EMPTY'
  | 'GOAL_MISALIGNED'
  | 'EVIDENCE_NOT_REFLECTED'
  | 'CLARIFICATION_WITH_AVAILABLE_EVIDENCE'
  | 'ALTERNATIVE_REQUEST_NOT_ACKNOWLEDGED'
  | 'ALTERNATIVE_NOT_OFFERED'
  | 'ALTERNATIVE_OFFER_TOO_DETAILED'
  | 'INTERNAL_LANGUAGE_EXPOSED'
  | 'LANGUAGE_STYLE_MISMATCH'
  | 'REPEATED_RESPONSE';

export type ResponseQualityDecision = 'pass' | 'repair';

export interface ResponseQualityResult {
  decision: ResponseQualityDecision;
  score: number;
  failure_codes: ResponseQualityFailureCode[];
  checks: {
    answer_terms: number;
    evidence_terms: number;
    goal_terms_covered: number;
    goal_terms_total: number;
    evidence_overlap: number;
    alternative_request_acknowledged: boolean;
    alternative_offered: boolean;
    alternative_offer_details_suppressed: boolean;
    language_signal: boolean;
    repeated: boolean;
  };
}

const stopWords = new Set([
  'a', 'about', 'an', 'and', 'are', 'can', 'could', 'do', 'does', 'for', 'from', 'get', 'give',
  'have', 'how', 'i', 'in', 'is', 'it', 'me', 'more', 'my', 'now', 'of', 'ok', 'okay', 'on', 'or',
  'please', 'show', 'some', 'sure', 'tell', 'that', 'the', 'there', 'this', 'to', 'want', 'was',
  'what', 'when', 'where', 'which', 'with', 'would', 'yes', 'you', 'your', 'details', 'information',
  'know', 'need', 'product', 'products', 'item', 'items', 'model', 'models', 'one', 'ones', 'device', 'devices',
  'unit', 'units',
]);

function terms(value: string) {
  return new Set((value.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}_-]*/gu) || [])
    .filter((token) => token.length > 2 && !stopWords.has(token)));
}

function normalizedIdentity(value: string) {
  return value.normalize('NFKC')
    .replace(/([\p{L}])(\p{N})/gu, '$1 $2')
    .replace(/(\p{N})([\p{L}])/gu, '$1 $2')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function includesIdentity(answer: string, identity: string) {
  const normalizedAnswer = normalizedIdentity(answer);
  const normalizedEntity = normalizedIdentity(identity);
  return normalizedEntity.length > 1 && normalizedAnswer.includes(normalizedEntity);
}

function evidenceFacts(request: GroundedGenerationRequest) {
  return request.evidence_blocks.map((block) => block.content).join(' ');
}

function queryFacts(request: GroundedGenerationRequest) {
  const plan = request.conversation_plan;
  return [
    request.user_query,
    ...(plan?.requested_information || []),
  ].join(' ');
}

function repeatedResponse(request: GroundedGenerationRequest, answer: string) {
  const previous = request.conversation_context?.recent_turns?.filter((turn) => turn.role === 'assistant').at(-1)?.content;
  if (!previous || answer.trim().length < 12) return false;
  const left = terms(previous);
  const right = terms(answer);
  if (!left.size || !right.size) return previous.trim().toLocaleLowerCase() === answer.trim().toLocaleLowerCase();
  const intersection = [...left].filter((token) => right.has(token)).length;
  return intersection / Math.max(left.size, right.size) >= 0.9;
}

/**
 * A conservative, provider-neutral quality gate. It judges response shape and
 * evidence/usefulness signals only; citations, facts, tools, and authorization
 * remain enforced by the grounded contract and policy layers.
 */
export function evaluateResponseQuality(request: GroundedGenerationRequest, response: GroundedResponse): ResponseQualityResult {
  const answer = response.answer.trim();
  const answerTerms = terms(answer);
  const evidenceTerms = terms(evidenceFacts(request));
  const queryTerms = terms(queryFacts(request));
  const style = localeStyle(request.locale);
  const nonEnglish = style !== 'english';
  // Translated answers cannot be compared token-for-token with English
  // evidence. Keep language-neutral anchors such as SKUs and numbers strict,
  // while leaving semantic translation to the provider and grounded citations.
  const neutral = (value: string) => [...terms(value)].filter((token) => /\d/.test(token));
  const neutralEvidenceTerms = new Set(neutral(evidenceFacts(request)));
  const neutralQueryTerms = new Set(neutral(queryFacts(request)));
  const neutralAnswerTerms = new Set(neutral(answer));
  const relevantQueryTerms = [...queryTerms].filter((token) => nonEnglish && neutralQueryTerms.size
    ? neutralEvidenceTerms.has(token)
    : evidenceTerms.has(token));
  // Product cards are deterministic UI data. They support the prose, but the
  // sentence itself must still answer the customer's request.
  const coveredGoalTerms = relevantQueryTerms.filter((token) => answerTerms.has(token));
  const isScriptLanguage = style === 'sinhala_script' || style === 'tamil_script';
  const lexicalOverlap = [...answerTerms].filter((token) => evidenceTerms.has(token)).length;
  const overlap = isScriptLanguage && neutralEvidenceTerms.size
    ? [...neutralAnswerTerms].filter((token) => neutralEvidenceTerms.has(token)).length
    : lexicalOverlap;
  const hasEvidence = request.evidence_references.length > 0 && request.evidence_blocks.length > 0;
  const languageSignal = localeStyle(request.locale) === 'english' || hasLanguageSignal(answer, request.locale);
  const repeated = repeatedResponse(request, answer);
  const alternativeResolution = request.resolution_context?.outcome === 'alternative';
  const alternativeReferences = new Set(request.resolution_context?.alternative_reference_ids || []);
  const alternativeCards = response.product_cards.filter((card) => alternativeReferences.has(card.source_reference));
  const alternativeOptions = request.resolution_context?.alternative_options || [];
  const alternativeRequestAcknowledged = !alternativeResolution
    || Boolean(request.resolution_context?.requested_entities.some((entity) => includesIdentity(answer, entity)));
  const alternativeOffered = !alternativeResolution
    || (alternativeCards.length ? alternativeCards : alternativeOptions).some((card) => includesIdentity(answer, card.name) || Boolean(card.sku && includesIdentity(answer, card.sku)));
  const alternativeDetailsSuppressed = !alternativeResolution || request.resolution_context?.offer_mode !== 'ask_permission'
    || !/(?:\bin\s+stock\b|\bout\s+of\s+stock\b|\bavailable\b|\bunavailable\b|\bsold\s+out\b|[$€£¥]\s*\d|\b\d+(?:[.,]\d+)?\s*[A-Z]{3}\b)/i.test(answer);
  const internalLanguageExposed = /\bexact\s+verified\s+catalog\s+match\b|\bresolution\s+context\b|\bgrounded\s+(?:response|answer)\b|\bretrieval\s+(?:result|evidence)\b/i.test(answer);
  const failures: ResponseQualityFailureCode[] = [];
  const goalCheckApplicable = (!nonEnglish || neutralQueryTerms.size > 0) && relevantQueryTerms.length > 0;

  if (!answer) failures.push('ANSWER_EMPTY');
  if (hasEvidence && goalCheckApplicable && coveredGoalTerms.length === 0) failures.push('GOAL_MISALIGNED');
  // Cards are deterministic UI data, but a generic sentence beside a card is
  // still not a direct answer. Require the prose itself to reflect evidence.
  if (hasEvidence && overlap === 0) failures.push('EVIDENCE_NOT_REFLECTED');
  if (hasEvidence && answer.includes('?') && overlap === 0) failures.push('CLARIFICATION_WITH_AVAILABLE_EVIDENCE');
  if (!alternativeRequestAcknowledged) failures.push('ALTERNATIVE_REQUEST_NOT_ACKNOWLEDGED');
  if (!alternativeOffered) failures.push('ALTERNATIVE_NOT_OFFERED');
  if (!alternativeDetailsSuppressed) failures.push('ALTERNATIVE_OFFER_TOO_DETAILED');
  if (internalLanguageExposed) failures.push('INTERNAL_LANGUAGE_EXPOSED');
  if (localeStyle(request.locale) !== 'english' && answer.length >= 12 && !languageSignal) failures.push('LANGUAGE_STYLE_MISMATCH');
  if (repeated) failures.push('REPEATED_RESPONSE');

  const denominator = 8;
  const score = Math.max(0, Math.min(1, (denominator - failures.length) / denominator));
  return {
    decision: failures.length ? 'repair' : 'pass',
    score,
    failure_codes: failures,
    checks: {
      answer_terms: answerTerms.size,
      evidence_terms: evidenceTerms.size,
      goal_terms_covered: coveredGoalTerms.length,
      goal_terms_total: queryTerms.size,
      evidence_overlap: overlap,
      alternative_request_acknowledged: alternativeRequestAcknowledged,
      alternative_offered: alternativeOffered,
      alternative_offer_details_suppressed: alternativeDetailsSuppressed,
      language_signal: languageSignal,
      repeated,
    },
  };
}

export function qualityRepairInstruction(result: ResponseQualityResult) {
  return `The previous response passed schema validation but failed response-quality checks (${result.failure_codes.join(', ')}). Produce a new answer that directly addresses the customer's current request, uses the supplied evidence, reflects the requested language style, avoids repetition and internal system terminology, and asks a question only when information is genuinely missing. For an alternative resolution, explicitly name the requested entity, explain naturally that it was not found in the current catalog, and name only supplied alternatives without presenting them as the requested item. When offer_mode is ask_permission, mention the alternative by name only and ask whether the customer wants details; do not include its price, stock, availability, or specifications yet. Return only the required JSON schema; preserve deterministic state, fallback, handoff, product_cards, and citation rules.`;
}
