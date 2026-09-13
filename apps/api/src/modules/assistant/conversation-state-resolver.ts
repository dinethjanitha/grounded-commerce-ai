import { assistantIntentDecisionSchema, type AssistantIntentDecision } from '@ai-saas/shared';
import type { IntentRoutingResult } from './intent-router.js';

function compact(value: string) {
  return value.trim().toLocaleLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s?'!-]/gu, ' ').replace(/\s+/g, ' ');
}

const handoffAffirmationPattern = /^(?:yes|yeah|yep|yup|sure|okay|ok|please|go ahead|do it|that would be great|that(?:'s| is) fine)\b/i;
const handoffOfferPattern = /\b(?:connect|team|human|agent|support queue|support team|representative|someone from support)\b/i;
const warrantySignalPattern = /\b(?:warrant[a-z]*|warrent[a-z]*|warrnent[a-z]*|guarant[a-z]*|guarent[a-z]*|waranti[a-z]*|waga\s*k[ie]+m[a-z]*|varandi[a-z]*|uttaravadam|utharawatham|වගකී[මම්][a-z]*|වගකීමක්?)\b/i;
const supportSignalPattern = /\b(?:warrant[a-z]*|warrent[a-z]*|warrnent[a-z]*|guarant[a-z]*|guarent[a-z]*|waranti[a-z]*|waga\s*k[ie]+m[a-z]*|varandi[a-z]*|uttaravadam|utharawatham|වගකී[මම්][a-z]*|වගකීමක්?|return[a-z]*|refund[a-z]*|repair[a-z]*|shipping|delivery|support|issue[a-z]*|problem[a-z]*|policy|service|aapasu[a-z]*|apahu[a-z]*|aith|thirumba|marupadiyum|maru\s*karan[a-z]*|hadaganna|awul[a-z]*|leda[a-z]*|ආපසු|මුදල්)\b/i;
const productDetailsSignalPattern = /\b(?:product|details?|information|features?|specifications?|full information)\b/i;
const handoffSignalPattern = /\b(?:human|person|agent|representative|team|support staff|take over|speak to|talk to|connect me|live support)\b/i;

/** Resolve a short confirmation only when the preceding assistant turn offered handoff. */
export function acceptsHandoffOffer(message: string, context: unknown): boolean {
  if (!handoffAffirmationPattern.test(compact(message)) || !context || typeof context !== 'object') return false;
  const recentTurns = (context as { recent_turns?: unknown }).recent_turns;
  if (!Array.isArray(recentTurns)) return false;
  const previousAssistant = [...recentTurns].reverse().find((turn) => turn && typeof turn === 'object' && (turn as { role?: unknown }).role === 'assistant') as { content?: unknown } | undefined;
  return typeof previousAssistant?.content === 'string' && handoffOfferPattern.test(previousAssistant.content);
}

/** Current customer text wins over stale semantic state from earlier turns. */
export function normalizeCurrentMessageDecision(result: IntentRoutingResult, message: string): IntentRoutingResult {
  const raw = result.decision;
  const text = compact(message);
  if (raw.intent === 'support' && !supportSignalPattern.test(text) && productDetailsSignalPattern.test(text)) {
    return { ...result, decision: assistantIntentDecisionSchema.parse({
      ...raw,
      intent: 'product_search',
      answer_type: 'product_details',
      speech_act: raw.speech_act === 'unknown' ? 'question' : raw.speech_act,
      reason_code: 'CURRENT_PRODUCT_REQUEST_OVERRIDES_CONTEXT',
      recommended_action: 'search_knowledge',
    }) };
  }
  if (warrantySignalPattern.test(text)) {
    const cleanedProductMentions = raw.product_mentions.filter((mention) => !warrantySignalPattern.test(mention) && !supportSignalPattern.test(mention) && !/^(?:how|what|can|return|refund|warranty|guarantee|repair|policy|shipping|delivery)\b/i.test(mention.trim()));
    return { ...result, decision: assistantIntentDecisionSchema.parse({
      ...raw,
      intent: 'support',
      answer_type: 'warranty',
      product_mentions: cleanedProductMentions,
      entity_type: cleanedProductMentions.length ? raw.entity_type : 'unknown',
      speech_act: raw.speech_act === 'unknown' ? 'question' : raw.speech_act,
      reason_code: 'CURRENT_WARRANTY_REQUEST_OVERRIDES_CONTEXT',
      recommended_action: 'search_knowledge',
    }) };
  }
  if ((raw.intent === 'product_search' || raw.intent === 'product_comparison') && supportSignalPattern.test(text)) {
    const cleanedProductMentions = raw.product_mentions.filter((mention) => !supportSignalPattern.test(mention) && !/^(?:how|what|can|return|refund|warranty|guarantee|repair|policy|shipping|delivery)\b/i.test(mention.trim()));
    return { ...result, decision: assistantIntentDecisionSchema.parse({
      ...raw,
      intent: 'support',
      answer_type: 'support',
      product_mentions: cleanedProductMentions,
      entity_type: cleanedProductMentions.length ? raw.entity_type : 'unknown',
      speech_act: raw.speech_act === 'unknown' ? 'question' : raw.speech_act,
      reason_code: 'CURRENT_SUPPORT_REQUEST_OVERRIDES_CONTEXT',
      recommended_action: 'search_knowledge',
    }) };
  }
  if (raw.intent === 'product_search' || raw.intent === 'product_comparison') {
    const answerType = raw.intent === 'product_comparison'
      ? 'comparison'
      : ['price', 'availability', 'product_details'].includes(raw.answer_type) ? raw.answer_type : 'product_details';
    const cleanedProductMentions = raw.product_mentions.filter((mention) => !/^(?:this|that|it|them|these|item|product)$/i.test(mention.trim()));
    return { ...result, decision: assistantIntentDecisionSchema.parse({
      ...raw,
      answer_type: answerType,
      product_mentions: cleanedProductMentions,
      entity_type: cleanedProductMentions.length ? raw.entity_type : 'unknown',
      speech_act: raw.speech_act === 'unknown' ? 'question' : raw.speech_act,
    }) };
  }
  return result;
}

export function isConfidentProviderHandoff(decision: AssistantIntentDecision, message: string): boolean {
  return decision.route === 'provider'
    && decision.intent === 'human_request'
    && decision.confidence >= 0.75
    && ['handoff', 'request', 'question'].includes(decision.speech_act)
    && handoffSignalPattern.test(compact(message));
}
