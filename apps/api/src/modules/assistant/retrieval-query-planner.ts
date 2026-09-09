import type { AssistantAnswerType, AssistantIntentDecision, AssistantRequestScope } from '@ai-saas/shared';
import type { AgentCustomerContext } from './sales-state.service.js';

function clean(value:string){return value.replace(/[\r\n\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,1_200);}
function normalizeCatalogEntity(value:string){
  return value.replace(/\bi\s+phones\b/gi,'iphones').replace(/\bi\s+phone\b/gi,'iphone').replace(/\s+/g,' ').trim();
}
function productIdentity(context:AgentCustomerContext){const product=context.active_product;if(!product)return null;return [product.name,product.sku].filter((value):value is string=>Boolean(value)).join(' ');}
function includesIdentity(message:string,context:AgentCustomerContext){const product=context.active_product;if(!product)return false;const normalized=message.toLocaleLowerCase();return [product.name,product.sku].filter((value):value is string=>Boolean(value)).some(value=>normalized.includes(value.toLocaleLowerCase()));}

export function planRetrievalQuery(message:string,intent:AssistantIntentDecision['intent'],context:AgentCustomerContext,answerType:AssistantAnswerType='general',productMentions:string[]=[],scope:AssistantRequestScope='summary',canonicalQuery?:string|null,lookupMode:AssistantIntentDecision['lookup_mode']='specific',entityType:AssistantIntentDecision['entity_type']='unknown'):string {
  const input=clean(canonicalQuery||message)||clean(message);const identity=productIdentity(context);
  if(lookupMode==='collection' && productMentions.length) {
    const entity=normalizeCatalogEntity(productMentions[0]);
    return clean(`${entity} ${entityType} products available catalog options ${input}`);
  }
  if(!identity)return input;
  if(productMentions.length&&!productMentions.some(mention=>identity.toLocaleLowerCase().includes(mention.toLocaleLowerCase())))return input;
  if(answerType==='warranty'||intent==='support')return clean(`${identity} warranty guarantee repair returns support policy ${input}`);
  if(answerType==='price')return clean(`${identity} price sale price discount ${input}`);
  if(answerType==='availability')return clean(`${identity} availability stock ${input}`);
  if(answerType==='product_details'||intent==='product_search')return clean(`${identity} product details specifications features ${scope==='all'?'warranty materials dimensions compatibility included items full information':''} ${input}`);
  // For an unresolved short follow-up, the active verified product is the
  // only context we carry into retrieval. We never infer business facts from
  // the conversation summary itself.
  if(includesIdentity(input,context)||input.split(/\s+/).filter(Boolean).length<=12)return clean(`${identity} ${input}`);
  return input;
}
