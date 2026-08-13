import { salesStageSchema, withTenantContext, type SalesStage } from '@ai-saas/shared';
import { decryptConversationValue, encryptConversationValue } from '../conversations/conversation.crypto.js';

export type VerifiedActiveProduct = {
  knowledge_item_id: string;
  name: string;
  sku: string | null;
};

export type AgentCustomerContext = {
  authority: 'customer_context_only';
  preferences?: string[];
  active_product?: VerifiedActiveProduct;
};

function safeContext(value: unknown):AgentCustomerContext {
  if(!value||typeof value!=='object')return {authority:'customer_context_only'};
  const raw=value as Record<string,unknown>;
  const preferences=Array.isArray(raw.preferences)
    ? raw.preferences.filter((item):item is string=>typeof item==='string').map(item=>item.slice(0,300)).slice(-10)
    : undefined;
  const product=raw.active_product&&typeof raw.active_product==='object'?raw.active_product as Record<string,unknown>:null;
  const activeProduct=product&&typeof product.knowledge_item_id==='string'&&typeof product.name==='string'
    ? {knowledge_item_id:product.knowledge_item_id,name:product.name.slice(0,500),sku:typeof product.sku==='string'?product.sku.slice(0,120):null}
    : undefined;
  return {authority:'customer_context_only',...(preferences?.length?{preferences}:{}),...(activeProduct?{active_product:activeProduct}:{})};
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
      const merged:AgentCustomerContext={authority:'customer_context_only',...(preferences.length?{preferences}:{}),...(incoming.active_product||current.active_product?{active_product:incoming.active_product||current.active_product}:{})};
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
