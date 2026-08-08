import { withTenantContext } from '@ai-saas/shared';
export class ConversionEventService{
  static async record(sql:any,input:{tenantId:string;conversationId:string;operationId:string;decisionId:string;eventType:string;stage:string;retention:Date;metadata?:Record<string,unknown>}){
    await sql`INSERT INTO conversion_events (tenant_id,conversation_id,operation_id,turn_decision_id,event_type,sales_stage,safe_metadata,retention_expires_at)
      VALUES (${input.tenantId},${input.conversationId},${input.operationId},${input.decisionId},${input.eventType},${input.stage},${sql.json(input.metadata||{})},${input.retention}) ON CONFLICT DO NOTHING`;
  }
}
