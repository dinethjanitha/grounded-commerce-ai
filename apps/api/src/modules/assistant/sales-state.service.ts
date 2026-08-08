import { salesStageSchema, withTenantContext, type SalesStage } from '@ai-saas/shared';
import { encryptConversationValue } from '../conversations/conversation.crypto.js';

export class SalesStateService {
  static async get(tenantId:string,conversationId:string):Promise<SalesStage>{
    return withTenantContext(tenantId,async(sql:any)=>{const [row]=await sql`SELECT sales_stage FROM conversation_agent_states WHERE conversation_id=${conversationId}`;return salesStageSchema.parse(row?.sales_stage||'new');});
  }
  static async save(tenantId:string,conversationId:string,retention:Date,input:{stage:SalesStage;intent:string;confidence:number;nextAction:string;customerContext?:Record<string,unknown>}){
    const encrypted=input.customerContext?encryptConversationValue(JSON.stringify({authority:'customer_context_only',...input.customerContext})):null;
    await withTenantContext(tenantId,async(sql:any)=>sql`INSERT INTO conversation_agent_states (tenant_id,conversation_id,sales_stage,last_intent,last_confidence,next_action,customer_context_ciphertext,encryption_version,retention_expires_at)
      VALUES (${tenantId},${conversationId},${input.stage},${input.intent},${input.confidence},${input.nextAction},${encrypted},1,${retention})
      ON CONFLICT (tenant_id,conversation_id) DO UPDATE SET sales_stage=EXCLUDED.sales_stage,last_intent=EXCLUDED.last_intent,last_confidence=EXCLUDED.last_confidence,
        next_action=EXCLUDED.next_action,customer_context_ciphertext=COALESCE(EXCLUDED.customer_context_ciphertext,conversation_agent_states.customer_context_ciphertext),updated_at=CURRENT_TIMESTAMP,retention_expires_at=EXCLUDED.retention_expires_at`);
  }
  static preferenceContext(message:string){
    if(!/\b(budget|prefer|need|want|looking for|like)\b/i.test(message))return undefined;
    return {preferences:[message.replace(/[\r\n]+/g,' ').slice(0,300)]};
  }
}
