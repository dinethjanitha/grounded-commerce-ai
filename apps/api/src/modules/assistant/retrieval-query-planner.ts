import type { AssistantAnswerType, AssistantIntentDecision, AssistantRequestScope } from '@ai-saas/shared';
import type { AgentCustomerContext } from './sales-state.service.js';

function clean(value:string){return value.replace(/[\r\n\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,1_200);}
function normalizeCatalogEntity(value: string) {
  return value
    .replace(/\b([ie])[\s-]+([a-z]{3,})\b/gi, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}
function productIdentity(context:AgentCustomerContext){const product=context.active_product;if(!product)return null;return [product.name,product.sku].filter((value):value is string=>Boolean(value)).join(' ');}
function includesIdentity(message:string,context:AgentCustomerContext){const product=context.active_product;if(!product)return false;const normalized=message.toLocaleLowerCase();return [product.name,product.sku].filter((value):value is string=>Boolean(value)).some(value=>normalized.includes(value.toLocaleLowerCase()));}

export function planRetrievalQuery(
  message: string,
  intent: AssistantIntentDecision['intent'],
  context: AgentCustomerContext,
  answerType: AssistantAnswerType = 'general',
  productMentions: string[] = [],
  scope: AssistantRequestScope = 'summary',
  canonicalQuery?: string | null,
  lookupMode: AssistantIntentDecision['lookup_mode'] = 'specific',
  entityType: AssistantIntentDecision['entity_type'] = 'unknown'
): string {
  const input = clean(canonicalQuery || message) || clean(message);
  const identity = productIdentity(context);
  const normalizedMentions = Array.from(
    new Set(productMentions.map((mention) => normalizeCatalogEntity(mention)).filter(Boolean))
  );
  const mentionText = normalizedMentions.join(' ');

  if (lookupMode === 'collection' && normalizedMentions.length) {
    const typeDescriptor = entityType && entityType !== 'unknown' ? `${entityType} ` : '';
    return clean(`${mentionText} ${typeDescriptor}products available catalog options ${input}`);
  }

  if (answerType === 'comparison' || intent === 'product_comparison') {
    return clean(`${identity ? `${identity} ` : ''}${mentionText} compare comparison specifications differences ${input}`);
  }

  if (!identity) {
    if (normalizedMentions.length && (answerType === 'availability' || answerType === 'price')) {
      const aspect = answerType === 'availability' ? 'availability stock' : 'price sale price discount';
      return clean(`${mentionText} ${aspect} ${input}`);
    }
    return input;
  }

  if (normalizedMentions.length && !normalizedMentions.some((mention) => identity.toLocaleLowerCase().includes(mention.toLocaleLowerCase()))) {
    return input;
  }

  if (answerType === 'warranty' || intent === 'support') return clean(`${identity} warranty guarantee repair returns support policy ${input}`);
  if (answerType === 'price') return clean(`${identity} price sale price discount ${input}`);
  if (answerType === 'availability') return clean(`${identity} availability stock ${input}`);
  if (answerType === 'product_details' || intent === 'product_search') return clean(`${identity} product details specifications features ${scope === 'all' ? 'warranty materials dimensions compatibility included items full information' : ''} ${input}`);
  // For an unresolved short follow-up, the active verified product is the
  // only context we carry into retrieval. We never infer business facts from
  // the conversation summary itself.
  if (includesIdentity(input, context) || input.split(/\s+/).filter(Boolean).length <= 12) return clean(`${identity} ${input}`);
  return input;
}
