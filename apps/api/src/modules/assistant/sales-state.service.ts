import { assistantAnswerTypeSchema, assistantConversationGoalSchema, assistantIntentSchema, assistantLanguageStyleSchema, assistantNextActionSchema, assistantRequestScopeSchema, assistantSpeechActSchema, conversationLocaleSchema, salesStageSchema, withTenantContext, type AssistantAnswerType, type AssistantConversationGoal, type AssistantIntentDecision, type AssistantLanguageStyle, type AssistantRequestScope, type AssistantSpeechAct, type SalesStage } from '@ai-saas/shared';
import { decryptConversationValue, encryptConversationValue } from '../conversations/conversation.crypto.js';

export type VerifiedActiveProduct = {
  knowledge_item_id: string;
  name: string;
  sku: string | null;
};

export type ConversationRequestFocus = {
  answer_type: AssistantAnswerType;
  scope: AssistantRequestScope;
  product: VerifiedActiveProduct | null;
  clarification_count: number;
  last_clarification: string | null;
};

export type ConversationSemanticState = {
  intent: AssistantIntentDecision['intent'];
  speech_act: AssistantSpeechAct;
  answer_type: AssistantAnswerType;
  scope: AssistantRequestScope;
  canonical_query: string | null;
  locale: string;
  conversation_goal: AssistantConversationGoal;
  requested_information: string[];
  missing_information: string[];
  recommended_action: AssistantIntentDecision['recommended_action'];
  language_style: AssistantLanguageStyle;
};

export type PendingAlternative = {
  requested_entity: string;
  alternatives: Array<{ knowledge_item_id: string; name: string; sku: string | null }>;
};

export type AgentCustomerContext = {
  authority: 'customer_context_only';
  customer_name?: string;
  preferences?: string[];
  active_product?: VerifiedActiveProduct;
  request_focus?: ConversationRequestFocus;
  semantic_state?: ConversationSemanticState;
  pending_alternative?: PendingAlternative | null;
};

function safeContext(value: unknown):AgentCustomerContext {
  if(!value||typeof value!=='object')return {authority:'customer_context_only'};
  const raw=value as Record<string,unknown>;
  const customerName=typeof raw.customer_name==='string'&&raw.customer_name.trim()?raw.customer_name.trim().slice(0,120):undefined;
  const preferences=Array.isArray(raw.preferences)
    ? raw.preferences.filter((item):item is string=>typeof item==='string').map(item=>item.slice(0,300)).slice(-10)
    : undefined;
  const product=raw.active_product&&typeof raw.active_product==='object'?raw.active_product as Record<string,unknown>:null;
  const activeProduct=product&&typeof product.knowledge_item_id==='string'&&typeof product.name==='string'
    ? {knowledge_item_id:product.knowledge_item_id,name:product.name.slice(0,500),sku:typeof product.sku==='string'?product.sku.slice(0,120):null}
    : undefined;
  const focus=raw.request_focus&&typeof raw.request_focus==='object'?raw.request_focus as Record<string,unknown>:null;
  const requestFocus=focus&&typeof focus.answer_type==='string'&&typeof focus.scope==='string'
    ? {answer_type:assistantAnswerTypeSchema.parse(focus.answer_type),scope:assistantRequestScopeSchema.parse(focus.scope),product:focus.product&&typeof focus.product==='object'?safeContext({active_product:focus.product}).active_product||null:null,clarification_count:typeof focus.clarification_count==='number'?Math.max(0,Math.min(5,Math.floor(focus.clarification_count))):0,last_clarification:typeof focus.last_clarification==='string'?focus.last_clarification.slice(0,500):null}
    : undefined;
  const semantic=raw.semantic_state&&typeof raw.semantic_state==='object'?raw.semantic_state as Record<string,unknown>:null;
  const pendingRaw=raw.pending_alternative;
  let pendingAlternative:PendingAlternative|null|undefined;
  if(pendingRaw===null) pendingAlternative=null;
  else if(pendingRaw&&typeof pendingRaw==='object'){
    const pending=pendingRaw as Record<string,unknown>;
    const requested=typeof pending.requested_entity==='string'&&pending.requested_entity.trim()?pending.requested_entity.trim().slice(0,200):null;
    const alternatives=Array.isArray(pending.alternatives)?pending.alternatives.map((item)=>{
      if(!item||typeof item!=='object')return null;
      const value=item as Record<string,unknown>;
      if(typeof value.knowledge_item_id!=='string'||!/^[0-9a-f-]{36}$/i.test(value.knowledge_item_id)||typeof value.name!=='string'||!value.name.trim())return null;
      return {knowledge_item_id:value.knowledge_item_id,name:value.name.trim().slice(0,500),sku:typeof value.sku==='string'?value.sku.slice(0,120):null};
    }).filter((item):item is NonNullable<typeof item>=>Boolean(item)).slice(0,3):[];
    if(requested&&alternatives.length)pendingAlternative={requested_entity:requested,alternatives};
  }
  let semanticState:ConversationSemanticState|undefined;
  if(semantic){
    const intent=assistantIntentSchema.safeParse(semantic.intent);
    const speechAct=assistantSpeechActSchema.safeParse(semantic.speech_act);
    const answerType=assistantAnswerTypeSchema.safeParse(semantic.answer_type);
    const scope=assistantRequestScopeSchema.safeParse(semantic.scope);
    const locale=conversationLocaleSchema.safeParse(semantic.locale);
    const goal=assistantConversationGoalSchema.safeParse(semantic.conversation_goal);
    const languageStyle=assistantLanguageStyleSchema.safeParse(semantic.language_style);
    const recommendedAction=assistantNextActionSchema.safeParse(semantic.recommended_action);
    if(intent.success&&speechAct.success&&answerType.success&&scope.success&&locale.success&&goal.success&&languageStyle.success&&recommendedAction.success){
      semanticState={intent:intent.data,speech_act:speechAct.data,answer_type:answerType.data,scope:scope.data,canonical_query:typeof semantic.canonical_query==='string'?semantic.canonical_query.slice(0,2_000):null,locale:locale.data,conversation_goal:goal.data,requested_information:Array.isArray(semantic.requested_information)?semantic.requested_information.filter((value):value is string=>typeof value==='string').map((value)=>value.slice(0,120)).slice(0,8):[],missing_information:Array.isArray(semantic.missing_information)?semantic.missing_information.filter((value):value is string=>typeof value==='string').map((value)=>value.slice(0,120)).slice(0,8):[],recommended_action:recommendedAction.data,language_style:languageStyle.data};
    }
  }
  return {authority:'customer_context_only',...(customerName?{customer_name:customerName}:{}),...(preferences?.length?{preferences}:{}),...(activeProduct?{active_product:activeProduct}:{}),...(requestFocus?{request_focus:requestFocus}:{}),...(semanticState?{semantic_state:semanticState}:{}),...(pendingRaw!==undefined?{pending_alternative:pendingAlternative||null}:{})};
}

function decodeContext(ciphertext:unknown,version:unknown):AgentCustomerContext {
  if(typeof ciphertext!=='string'||!ciphertext)return {authority:'customer_context_only'};
  try{return safeContext(JSON.parse(decryptConversationValue(ciphertext,Number(version)||1)));}catch{return {authority:'customer_context_only'};}
}

export class SalesStateService {
  static async get(tenantId:string,conversationId:string):Promise<SalesStage>{
    return withTenantContext(tenantId,async(sql:any)=>{const [row]=await sql`SELECT sales_stage FROM conversation_agent_states WHERE conversation_id=${conversationId}`;return salesStageSchema.parse(row?.sales_stage||'new');});
  }
  static async getContext(tenantId:string,conversationId:string):Promise<AgentCustomerContext>{
    return withTenantContext(tenantId,async(sql:any)=>{
      const [row]=await sql`SELECT customer_context_ciphertext,encryption_version FROM conversation_agent_states WHERE conversation_id=${conversationId}`;
      return decodeContext(row?.customer_context_ciphertext,row?.encryption_version);
    });
  }
  static async save(tenantId:string,conversationId:string,retention:Date,input:{stage:SalesStage;intent:string;confidence:number;nextAction:string;customerContext?:Record<string,unknown>}){
    await withTenantContext(tenantId,async(sql:any)=>{
      const [row]=await sql`SELECT customer_context_ciphertext,encryption_version FROM conversation_agent_states WHERE conversation_id=${conversationId} FOR UPDATE`;
      const current=decodeContext(row?.customer_context_ciphertext,row?.encryption_version);
      const incoming=safeContext({authority:'customer_context_only',...(input.customerContext||{})});
      const preferences=[...(current.preferences||[]),...(incoming.preferences||[])].filter((value,index,all)=>all.indexOf(value)===index).slice(-10);
      const pendingAlternative=incoming.pending_alternative!==undefined?incoming.pending_alternative:current.pending_alternative;
      const merged:AgentCustomerContext={authority:'customer_context_only',...(incoming.customer_name||current.customer_name?{customer_name:incoming.customer_name||current.customer_name}:{}),...(preferences.length?{preferences}:{}),...(incoming.active_product||current.active_product?{active_product:incoming.active_product||current.active_product}:{}),...(incoming.request_focus||current.request_focus?{request_focus:incoming.request_focus||current.request_focus}:{}),...(incoming.semantic_state||current.semantic_state?{semantic_state:incoming.semantic_state||current.semantic_state}:{}),...(pendingAlternative?{pending_alternative:pendingAlternative}:incoming.pending_alternative===null?{pending_alternative:null}:{})};
      const encrypted=encryptConversationValue(JSON.stringify(merged));
      await sql`INSERT INTO conversation_agent_states (tenant_id,conversation_id,sales_stage,last_intent,last_confidence,next_action,customer_context_ciphertext,encryption_version,retention_expires_at)
        VALUES (${tenantId},${conversationId},${input.stage},${input.intent},${input.confidence},${input.nextAction},${encrypted},1,${retention})
        ON CONFLICT (tenant_id,conversation_id) DO UPDATE SET sales_stage=EXCLUDED.sales_stage,last_intent=EXCLUDED.last_intent,last_confidence=EXCLUDED.last_confidence,
          next_action=EXCLUDED.next_action,customer_context_ciphertext=EXCLUDED.customer_context_ciphertext,updated_at=CURRENT_TIMESTAMP,retention_expires_at=EXCLUDED.retention_expires_at`;
    });
  }
  static preferenceContext(message:string){
    if(!/\b(budget|prefer|need|want|looking for|like|ona|one|kamathi|ganna|hoyan|venum|thedu|virumb|பட்ஜெட்|வேண்டும்)\b/i.test(message))return undefined;
    return {preferences:[message.replace(/[\r\n]+/g,' ').slice(0,300)]};
  }
}
