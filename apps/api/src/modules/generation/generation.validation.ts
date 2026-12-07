import {
  INVALID_GENERATED_OUTPUT_MESSAGE, PROVIDER_UNAVAILABLE_MESSAGE, groundedResponseSchema, localeStyle, validateGroundedResponse,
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

function hasSupportedNumericClaim(request: GroundedGenerationRequest, claim: string) {
  const compact = compactNumeric(claim);
  const evidence = evidenceForNumericClaim(request, claim);
  if (evidence.includes(compact)) return true;
  if (/^\d+(?:[.,]\d+)?\s*(?:units?|items?)$/i.test(claim.trim())) {
    const qty = compactNumeric(claim.replace(/\s*(?:units?|items?)$/i, ''));
    const stockPattern = new RegExp(`\\b(?:stock|quantity|qty|units?)\\s*[:=]?\\s*${qty.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (request.evidence_blocks.some((b) => b.source_type === 'product' && stockPattern.test(b.content))) return true;
  }
  const hasCurrencySymbol = /[$€£¥]/.test(claim);
  if (hasCurrencySymbol || compact.endsWith('00')) {
    const plainDigits = compact.replace(/\.00$/, '');
    if (plainDigits && plainDigits !== compact && evidence.includes(plainDigits)) return true;
    const withDecimals = `${compact}.00`;
    if (hasCurrencySymbol && !compact.includes('.') && evidence.includes(withDecimals)) return true;
  }
  return false;
}

function hasSupportedCurrencyCodeClaim(request: GroundedGenerationRequest, claim: string) {
  const compact = compactNumeric(claim);
  if (evidenceForNumericClaim(request, claim).includes(compact)) return true;
  const codeMatch = claim.match(/\b([A-Z]{3})\b/);
  const numberMatch = claim.match(/\d+(?:[.,]\d+)*/);
  if (!codeMatch || !numberMatch) return false;
  const currencyRegex = new RegExp(`\\b${codeMatch[1].toLowerCase()}\\b`);
  const compactNumber = compactNumeric(numberMatch[0]);
  const baseNumber = compactNumber.replace(/\.00$/, '');
  return request.evidence_blocks
    .filter((block) => block.source_type === 'product')
    .some((block) => {
      const compactBlock = compactNumeric(block.content);
      const hasAmount = compactBlock.includes(compactNumber)
        || (baseNumber !== compactNumber && compactBlock.includes(baseNumber))
        || (!compactNumber.includes('.') && compactBlock.includes(`${compactNumber}.00`));
      return hasAmount && currencyRegex.test(normalized(block.content));
    });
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

function localizedGenerationFallback(locale: string, kind: 'verified' | 'alternative' | 'unavailable', reason: 'PROVIDER_UNAVAILABLE' | 'INVALID_GENERATED_OUTPUT', alternativeName?: string, requested?: string) {
  const style = localeStyle(locale);
  if (style === 'sinhala_romanized') {
    if (kind === 'alternative') return `${requested || 'Oya illapu product eka'} current catalog eke hambune naha. ${alternativeName || 'Wena relevant product ekak'} gena balanna onada?`;
    if (kind === 'verified') return 'Thahawuru details hambuna. Danata full answer eka hadanna bari una, namuth pahala thiyena product card saha sources verified data matha pamanai.';
    return 'Danata thahawuru details ekka full answer ekak hadanna bari una. Tikakin aye try karanna.';
  }
  if (style === 'tamil_romanized') {
    if (kind === 'alternative') return `${requested || 'Neenga ketta product'} current catalog-la kidaikkala. ${alternativeName || 'Oru related product'} patri therinjukka venuma?`;
    if (kind === 'verified') return 'Urudhiyaana details kidaichirukku. Ippo full answer prepare panna mudiyala, aana keezha irukkura product card-um sources-um verified data dhaan.';
    return 'Ippo verified details-oda full answer prepare panna mudiyala. Konjam nerathula thirumba try pannunga.';
  }
  if (style === 'sinhala_script') {
    if (kind === 'alternative') return `${requested || 'ඔබ ඉල්ලූ නිෂ්පාදනය'} වත්මන් catalog එකේ හමු වුණේ නැහැ. ${alternativeName || 'සම්බන්ධ නිෂ්පාදනයක්'} ගැන විස්තර බලන්න කැමතිද?`;
    if (kind === 'verified') return 'තහවුරු කළ තොරතුරු හමු වුණා. මේ මොහොතේ සම්පූර්ණ පිළිතුර සකස් කළ නොහැකි වුණත්, පහත නිෂ්පාදන කාඩ්පත සහ මූලාශ්‍ර තහවුරු කළ දත්ත මතයි.';
    return 'දැනට තහවුරු කළ තොරතුරු සමඟ සම්පූර්ණ පිළිතුර සකස් කළ නොහැක. මොහොතකින් නැවත උත්සාහ කරන්න.';
  }
  if (style === 'tamil_script') {
    if (kind === 'alternative') return `${requested || 'நீங்கள் கேட்ட தயாரிப்பு'} தற்போதைய catalog-ல் கிடைக்கவில்லை. ${alternativeName || 'தொடர்புடைய தயாரிப்பு'} பற்றிய விவரங்களைப் பார்க்க விரும்புகிறீர்களா?`;
    if (kind === 'verified') return 'உறுதிப்படுத்தப்பட்ட தகவல் கிடைத்துள்ளது. இப்போது முழுப் பதிலை உருவாக்க முடியவில்லை, ஆனால் கீழே உள்ள தயாரிப்பு அட்டையும் ஆதாரங்களும் உறுதிப்படுத்தப்பட்ட தரவையே காட்டுகின்றன.';
    return 'இப்போது உறுதிப்படுத்தப்பட்ட தகவலுடன் முழுப் பதிலை உருவாக்க முடியவில்லை. சிறிது நேரத்தில் மீண்டும் முயற்சிக்கவும்.';
  }
  if (kind === 'alternative') return `I could not find ${requested || 'that item'} in the current catalog, but ${alternativeName || 'a related product'} may be relevant. Would you like its details?`;
  if (kind === 'verified') return 'I found verified details. I could not prepare the full answer just now, but the product card and sources shown below are based only on verified data.';
  return reason === 'PROVIDER_UNAVAILABLE' ? PROVIDER_UNAVAILABLE_MESSAGE : INVALID_GENERATED_OUTPUT_MESSAGE;
}

export function safeGenerationFallback(preview: GroundedResponse, reason: 'PROVIDER_UNAVAILABLE' | 'INVALID_GENERATED_OUTPUT' = 'INVALID_GENERATED_OUTPUT', answerType: GroundedGenerationRequest['answer_type'] = 'product_details', resolutionContext?: GroundedGenerationRequest['resolution_context'], locale = 'en', channel?: GroundedGenerationRequest['channel']): GroundedResponse {
  if (['no_evidence', 'conflicting_evidence', 'human_handoff'].includes(preview.state)) return preview;
  const alternativeOffer = resolutionContext?.outcome === 'alternative' && resolutionContext.offer_mode === 'ask_permission' && resolutionContext.alternative_options.length
    ? localizedGenerationFallback(locale, 'alternative', reason, resolutionContext.alternative_options[0].name, resolutionContext.requested_entities.join(', '))
    : null;
  let message = alternativeOffer
      ? alternativeOffer
      : preview.product_cards.length
      // This is a last-resort response after provider or validation failure.
      // The card and citations remain server-owned verified evidence.
      ? (channel === 'whatsapp'
          ? (() => {
              const card = preview.product_cards[0];
              const price = card.price ? `Price: $${card.price}${card.sale_price ? ` (Sale: $${card.sale_price})` : ''}` : '';
              const status = card.availability ? `Status: ${card.availability.replace(/_/g, ' ')}` : '';
              const desc = (card as any).description ? (card as any).description : '';
              return [`Here are the verified details for ${card.name}:`, price, status, desc].filter(Boolean).join('\n');
            })()
          : localizedGenerationFallback(locale, 'verified', reason))
      : localizedGenerationFallback(locale, 'unavailable', reason);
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
      && !hasSupportedNumericClaim(request, claim)) throw new Error('UNSUPPORTED_NUMERIC_CLAIM');
  }
  for (const match of parsed.answer.matchAll(currencyCodeClaimPattern)) {
    const claim = match[0];
    const compact = compactNumeric(claim);
    if (compact && !isModelIdentifierClaim(request, parsed.answer, match.index, claim)
      && !hasSupportedCurrencyCodeClaim(request, claim)) throw new Error('UNSUPPORTED_NUMERIC_CLAIM');
  }
  for (const code of parsed.answer.match(productCodePattern) || []) {
    if (!evidenceText.includes(normalized(code))) throw new Error('UNSUPPORTED_PRODUCT_CODE');
  }
  for (const availability of parsed.answer.match(availabilityPattern) || []) {
    const claimState = availabilityState(availability);
    const supportedStates = new Set((evidenceText.match(availabilityPattern) || []).map(availabilityState));
    const alternativeUnavailableAllowed = request.resolution_context?.outcome === 'alternative' && claimState === 'unavailable';
    if (!claimState || (!supportedStates.has(claimState) && !alternativeUnavailableAllowed)) throw new Error('UNSUPPORTED_AVAILABILITY_CLAIM');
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
