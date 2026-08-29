import {
  INVALID_GENERATED_OUTPUT_MESSAGE, PROVIDER_UNAVAILABLE_MESSAGE, groundedResponseSchema, validateGroundedResponse,
  type GroundedGenerationRequest, type GroundedResponse,
} from '@ai-saas/shared';

const urlPattern = /https?:\/\/[^\s)\]}>'"]+/gi;
const htmlPattern = /<\/?[a-z][^>]*>|javascript:|data:text\/html/i;
const internalPattern = /\b(chain[- ]of[- ]thought|hidden reasoning|system prompt|developer message|internal instruction)\b/i;
const numericPattern = /(?:[$€£¥]\s*)?\d+(?:[.,]\d+)*(?:\s*%|\s*[A-Z]{3})?/g;
const productCodePattern = /\b(?=[A-Z0-9-]{5,}\b)(?=[A-Z0-9-]*\d)[A-Z0-9]+(?:-[A-Z0-9]+)+\b/g;
const availabilityPattern = /\b(not[ _-]?available|in[ _-]?stock|out[ _-]?of[ _-]?stock|available|unavailable|pre[ _-]?order|back[ _-]?order|sold[ _-]?out)\b/gi;

function normalized(value: string) { return value.toLowerCase().replace(/\s+/g, ' ').trim(); }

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
  for (const claim of parsed.answer.match(numericPattern) || []) {
    const compact = normalized(claim).replace(/[$€£¥,%\s]/g, '');
    if (compact && !evidenceText.replace(/[$€£¥,%\s]/g, '').includes(compact)) throw new Error('UNSUPPORTED_NUMERIC_CLAIM');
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
