import { hasLanguageSignal, localeStyle, type GroundedGenerationRequest, type GroundedResponse } from '@ai-saas/shared';

export type ResponseQualityFailureCode =
  | 'ANSWER_EMPTY'
  | 'GOAL_MISALIGNED'
  | 'EVIDENCE_NOT_REFLECTED'
  | 'CLARIFICATION_WITH_AVAILABLE_EVIDENCE'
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
    language_signal: boolean;
    repeated: boolean;
  };
}

const stopWords = new Set([
  'a', 'about', 'an', 'and', 'are', 'can', 'could', 'do', 'does', 'for', 'from', 'give',
  'have', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'please', 'tell',
  'that', 'the', 'there', 'this', 'to', 'want', 'was', 'what', 'when', 'where', 'which',
  'with', 'would', 'you', 'your', 'details', 'information', 'know', 'need', 'show',
]);

function terms(value: string) {
  return new Set((value.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}_-]*/gu) || [])
    .filter((token) => token.length > 2 && !stopWords.has(token)));
}

function responseFacts(response: GroundedResponse) {
  return response.product_cards.flatMap((card) => [
    card.name, card.sku || '', card.price || '', card.sale_price || '', card.currency || '', card.availability || '',
  ]).join(' ');
}

function evidenceFacts(request: GroundedGenerationRequest) {
  return request.evidence_blocks.map((block) => block.content).join(' ');
}

function queryFacts(request: GroundedGenerationRequest) {
  const plan = request.conversation_plan;
  return [
    request.user_query,
    ...(plan?.requested_information || []),
    ...(plan?.conversation_goal && plan.conversation_goal !== 'unknown' ? [plan.conversation_goal] : []),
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
  const facts = terms(responseFacts(response));
  const answerAndFacts = new Set([...answerTerms, ...facts]);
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
  const coveredGoalTerms = relevantQueryTerms.filter((token) => answerAndFacts.has(token));
  const lexicalOverlap = [...answerTerms].filter((token) => evidenceTerms.has(token)).length;
  const overlap = nonEnglish && neutralEvidenceTerms.size
    ? [...neutralAnswerTerms].filter((token) => neutralEvidenceTerms.has(token)).length
    : lexicalOverlap;
  const hasEvidence = request.evidence_references.length > 0 && request.evidence_blocks.length > 0;
  const languageSignal = localeStyle(request.locale) === 'english' || hasLanguageSignal(answer, request.locale);
  const repeated = repeatedResponse(request, answer);
  const failures: ResponseQualityFailureCode[] = [];
  const goalCheckApplicable = (!nonEnglish || neutralQueryTerms.size > 0) && relevantQueryTerms.length > 0;

  if (!answer) failures.push('ANSWER_EMPTY');
  if (hasEvidence && goalCheckApplicable && coveredGoalTerms.length === 0) failures.push('GOAL_MISALIGNED');
  // Cards are deterministic UI data, but a generic sentence beside a card is
  // still not a direct answer. Require the prose itself to reflect evidence.
  if (hasEvidence && overlap === 0 && facts.size === 0) failures.push('EVIDENCE_NOT_REFLECTED');
  if (hasEvidence && answer.includes('?') && overlap === 0) failures.push('CLARIFICATION_WITH_AVAILABLE_EVIDENCE');
  if (localeStyle(request.locale) !== 'english' && answer.length >= 12 && !languageSignal) failures.push('LANGUAGE_STYLE_MISMATCH');
  if (repeated) failures.push('REPEATED_RESPONSE');

  const denominator = 5;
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
      language_signal: languageSignal,
      repeated,
    },
  };
}

export function qualityRepairInstruction(result: ResponseQualityResult) {
  return `The previous response passed schema validation but failed response-quality checks (${result.failure_codes.join(', ')}). Produce a new answer that directly addresses the customer's current request, uses the supplied evidence, reflects the requested language style, avoids repetition, and asks a question only when information is genuinely missing. Return only the required JSON schema; preserve deterministic state, fallback, handoff, product_cards, and citation rules.`;
}
