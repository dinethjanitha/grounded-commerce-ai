import {
  INVALID_GENERATED_OUTPUT_MESSAGE, PROVIDER_UNAVAILABLE_MESSAGE, groundedResponseSchema, validateGroundedResponse,
  type GroundedGenerationRequest, type GroundedResponse,
} from '@ai-saas/shared';

const urlPattern = /https?:\/\/[^\s)\]}>'"]+/gi;
const htmlPattern = /<\/?[a-z][^>]*>|javascript:|data:text\/html/i;
const internalPattern = /\b(chain[- ]of[- ]thought|hidden reasoning|system prompt|developer message|internal instruction)\b/i;
const numericClaimPattern = /(?:[$€£¥]\s*)?\d+(?:[.,]\d+)*(?:\s*%|\s*(?:calendar|business|working)?\s*(?:days?|weeks?|months?|years?|hours?|units?|items?))?/gi;
const currencyCodeClaimPattern = /(?:\b[A-Z]{3}\s+\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s+[A-Z]{3}\b)/gi;
const productCodePattern = /\b(?=[A-Z0-9-]{5,}\b)(?=[A-Z0-9-]*\d)[A-Z0-9]+(?:-[A-Z0-9]+)+\b/g;
const availabilityPattern = /\b(not[ _-]?available|in[ _-]?stock|out[ _-]?of[ _-]?stock|available|unavailable|pre[ _-]?order|back[ _-]?order|sold[ _-]?out)\b/gi;

function normalized(value: string) { return value.toLowerCase().replace(/\s+/g, ' ').trim(); }

function compactNumeric(value: string) {
  return normalized(value).replace(/[$€£¥,%\s]/g, '');
}

function evidenceForNumericClaim(request: GroundedGenerationRequest, claim: string) {
  const durationOrPolicyQuantity = /\b(?:calendar|business|working)?\s*(?:days?|weeks?|months?|years?|hours?)\b/i.test(claim);
  const monetaryClaim = /[$€£¥]|\b[A-Z]{3}\b/i.test(claim);
  const allowedTypes = monetaryClaim
    ? new Set(['product'])
    : durationOrPolicyQuantity
      ? new Set(['faq', 'policy', 'article'])
      : null;
  const blocks = allowedTypes
    ? request.evidence_blocks.filter((block) => allowedTypes.has(block.source_type))
    : request.evidence_blocks;
  return compactNumeric(blocks.map((block) => block.content).join(' '));
}

// Product/model identifiers are entity references, not independently asserted
// business facts. A query such as "iPhone 12" therefore must not be rejected
// merely because the generated answer repeats "12" while prices, durations,
// percentages, and other factual quantities remain subject to evidence.
function isModelIdentifierClaim(request: GroundedGenerationRequest, answer: string, index: number, claim: string) {
  if (/[\u0024\u20ac\u00a3\u00a5%]/.test(claim) || /\b(?:calendar|business|working)?\s*(?:days?|weeks?|months?|years?|hours?|units?|items?)\b/i.test(claim)) return false;
  const number = claim.replace(/[^\d]/g, '');
  if (!number) return false;
  const identityLines = request.evidence_blocks
    .filter((block) => block.source_type === 'product')
    .flatMap((block) => block.content.split(/\r?\n/))
    .filter((line) => /^(?:product|sku|brand|category)\s*:/i.test(line));
  const identityContext = [request.user_query, ...identityLines].join(' ');
  const modelNumbers = new Set<string>();
  const modelPattern = /\b[\p{L}][\p{L}\d_-]{1,30}\s*(\d{1,4}[a-z]?)\b/giu;
  for (const match of identityContext.matchAll(modelPattern)) modelNumbers.add(match[1].replace(/[^\d]/g, ''));
  if (!modelNumbers.has(number)) return false;
  // The same model number must be attached to an entity in the generated
  // sentence; this prevents a nearby word such as "costs 20" from qualifying.
  const before = answer.slice(Math.max(0, index - 40), index);
  const after = answer.slice(index + claim.length, index + claim.length + 40);
  const attached = new RegExp(`\\b[\\p{L}][\\p{L}\\d_-]{1,30}\\s*${number}[a-z]?\\b`, 'iu');
  return attached.test(`${before}${claim}${after}`);
}

function isInlineCitationMarker(answer: string, index: number, claim: string) {
  return answer.slice(Math.max(0, index - 1), index) === '['
    && answer.slice(index + claim.length, index + claim.length + 1) === ']';
}

function availabilityState(value: string) {
  const normalizedValue = normalized(value).replace(/[_-]+/g, ' ');
  if (/\b(out of stock|not available|unavailable|sold out)\b/.test(normalizedValue)) return 'unavailable';
  if (/\b(in stock|available)\b/.test(normalizedValue)) return 'available';
  if (/\bpre ?order\b/.test(normalizedValue)) return 'preorder';
  if (/\bback ?order\b/.test(normalizedValue)) return 'backorder';
  return null;
}

function deterministicProductSummary(preview: GroundedResponse, answerType: GroundedGenerationRequest['answer_type'], resolutionContext?: GroundedGenerationRequest['resolution_context']) {
  const cards = preview.product_cards.slice(0, 10);
  if (answerType === 'warranty' || answerType === 'support') {
    const names = cards.map((card) => card.name).filter(Boolean);
    const subject = names.length === 1 ? ` for ${names[0]}` : '';
    return `I could not verify the requested support or warranty information${subject} from the published sources. I do not want to guess. Would you like me to connect you with the team?`;
  }
  const lines = cards.map((card) => {
    const fields = [
      answerType === 'product_details' && card.brand ? `Brand: ${card.brand}` : null,
      answerType === 'product_details' && card.sku ? `SKU: ${card.sku}` : null,
      (answerType === 'price' || answerType === 'product_details') && card.price ? `Price: ${card.price}${card.currency ? ` ${card.currency}` : ''}` : null,
      (answerType === 'price' || answerType === 'product_details') && card.sale_price ? `Sale price: ${card.sale_price}${card.currency ? ` ${card.currency}` : ''}` : null,
      (answerType === 'availability' || answerType === 'product_details') && card.availability ? `Availability: ${card.availability.replace(/_/g, ' ')}` : null,
      answerType === 'product_details' && card.category ? `Category: ${card.category}` : null,
    ].filter((value): value is string => Boolean(value));
    return `${card.name}${fields.length ? `\n${fields.map((field) => `- ${field}`).join('\n')}` : ''}`;
  });
  if (resolutionContext?.outcome === 'alternative' && resolutionContext.requested_entities.length) {
    const requested = resolutionContext.requested_entities.join(', ');
    return `I couldn't find ${requested} in the current catalog, but I found these other options:\n\n${lines.join('\n\n')}`;
  }
  return cards.length === 1
    ? `Here are the verified details for ${cards[0].name}:\n${lines[0].split('\n').slice(1).join('\n') || '- Verified product information is available in the product card.'}`
    : `Here are the verified products I found:\n\n${lines.join('\n\n')}`;
}

export function safeGenerationFallback(preview: GroundedResponse, reason: 'PROVIDER_UNAVAILABLE' | 'INVALID_GENERATED_OUTPUT' = 'INVALID_GENERATED_OUTPUT', answerType: GroundedGenerationRequest['answer_type'] = 'product_details', resolutionContext?: GroundedGenerationRequest['resolution_context']): GroundedResponse {
  if (['no_evidence', 'conflicting_evidence', 'human_handoff'].includes(preview.state)) return preview;
  const alternativeOffer = resolutionContext?.outcome === 'alternative' && resolutionContext.offer_mode === 'ask_permission' && resolutionContext.alternative_options.length
    ? `I couldn't find ${resolutionContext.requested_entities.join(', ')} in the current catalog, but ${resolutionContext.alternative_options[0].name} could be a good option. Would you like to hear more about it?`
    : null;
  const message = alternativeOffer
      ? alternativeOffer
      : reason === 'PROVIDER_UNAVAILABLE'
        ? PROVIDER_UNAVAILABLE_MESSAGE
      : preview.product_cards.length
      ? deterministicProductSummary(preview, answerType, resolutionContext)
      : INVALID_GENERATED_OUTPUT_MESSAGE;
  return groundedResponseSchema.parse({
    ...preview,
    answer: message,
    citations: preview.citations,
    fallback: { code: reason, message, handoff: false },
    handoff: false,
  });
}

export function finalizeGeneratedResponse(
  output: unknown,
  request: GroundedGenerationRequest,
  preview: GroundedResponse,
): GroundedResponse {
  const parsed = validateGroundedResponse(output, request.evidence_references);
  if (['no_evidence', 'conflicting_evidence', 'human_handoff'].includes(request.state)) throw new Error('GENERATION_NOT_ALLOWED');
  if (parsed.state !== preview.state || parsed.handoff !== preview.handoff) {
    throw new Error('DETERMINISTIC_STATE_TAMPERING');
  }
  if (parsed.product_cards.length > 0) throw new Error('MODEL_PRODUCT_CARDS_REJECTED');
  if (!parsed.answer.trim() || parsed.citations.length === 0) throw new Error('CITATIONS_REQUIRED');
  if (htmlPattern.test(parsed.answer) || internalPattern.test(parsed.answer)) throw new Error('UNSAFE_ANSWER_CONTENT');

  const evidenceText = normalized([
    ...request.evidence_blocks.map((block) => block.content),
    ...preview.product_cards.flatMap((card) => Object.values(card).filter((value): value is string => typeof value === 'string')),
  ].join(' '));
  for (const url of parsed.answer.match(urlPattern) || []) {
    const withoutSentencePunctuation = url.replace(/[.,;:!?]+$/, '');
    const allowed = preview.product_cards.some((card) => card.product_url === url || card.image_url === url
      || card.product_url === withoutSentencePunctuation || card.image_url === withoutSentencePunctuation);
    if (!allowed) throw new Error('INVENTED_URL');
  }
  for (const match of parsed.answer.matchAll(numericClaimPattern)) {
    const claim = match[0];
    if (isInlineCitationMarker(parsed.answer, match.index, claim)) continue;
    const compact = compactNumeric(claim);
    if (compact && !isModelIdentifierClaim(request, parsed.answer, match.index, claim)
      && !evidenceForNumericClaim(request, claim).includes(compact)) throw new Error('UNSUPPORTED_NUMERIC_CLAIM');
  }
  for (const match of parsed.answer.matchAll(currencyCodeClaimPattern)) {
    const claim = match[0];
    const compact = compactNumeric(claim);
    if (compact && !isModelIdentifierClaim(request, parsed.answer, match.index, claim)
      && !evidenceForNumericClaim(request, claim).includes(compact)) throw new Error('UNSUPPORTED_NUMERIC_CLAIM');
  }
  for (const code of parsed.answer.match(productCodePattern) || []) {
    if (!evidenceText.includes(normalized(code))) throw new Error('UNSUPPORTED_PRODUCT_CODE');
  }
  for (const availability of parsed.answer.match(availabilityPattern) || []) {
    const claimState = availabilityState(availability);
    const supportedStates = new Set((evidenceText.match(availabilityPattern) || []).map(availabilityState));
    if (!claimState || !supportedStates.has(claimState)) throw new Error('UNSUPPORTED_AVAILABILITY_CLAIM');
  }

  const canonical = new Map(preview.citations.map((citation) => [citation.reference_id, citation]));
  const ids = [...new Set(parsed.citations.map((citation) => citation.reference_id))];
  const citations = ids.map((id) => canonical.get(id)).filter((citation): citation is NonNullable<typeof citation> => Boolean(citation));
  if (citations.length !== ids.length) throw new Error('UNKNOWN_CITATION');
  // Fallback metadata is owned by the server. Models may omit or rephrase it
  // while formatting a partially supported answer; canonicalize it after the
  // answer and citation safety checks instead of rejecting the whole turn.
  return groundedResponseSchema.parse({ ...parsed, product_cards: preview.product_cards, citations, fallback: preview.fallback, handoff: preview.handoff });
}