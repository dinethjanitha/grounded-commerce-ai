import { assistantBehaviorPolicySchema, type AssistantBehaviorPolicy, withTenantContext } from '@ai-saas/shared';

const defaults: AssistantBehaviorPolicy = {
  mode: 'hybrid', greeting: 'agent', social: 'agent', clarification: 'template',
  no_evidence: 'template', handoff: 'template', custom_instructions: '',
};

function map(row: any): AssistantBehaviorPolicy {
  return assistantBehaviorPolicySchema.parse({
    mode: row.mode, greeting: row.greeting, social: row.social, clarification: row.clarification,
    no_evidence: row.no_evidence, handoff: row.handoff, custom_instructions: row.custom_instructions || '',
  });
}

export class AssistantBehaviorService {
  static async get(tenantId: string): Promise<AssistantBehaviorPolicy> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT * FROM tenant_assistant_behavior_policies WHERE tenant_id=${tenantId}`;
      return row ? map(row) : defaults;
    });
  }

  static async update(tenantId: string, actor: { userId: string; requestId: string }, value: unknown): Promise<AssistantBehaviorPolicy> {
    const policy = assistantBehaviorPolicySchema.parse(value);
    return withTenantContext(tenantId, async (sql: any) => {
      const [previous] = await sql`SELECT version,mode,greeting,social,clarification,no_evidence,handoff FROM tenant_assistant_behavior_policies WHERE tenant_id=${tenantId}`;
      const version = Number(previous?.version || 0) + 1;
      const [row] = await sql`INSERT INTO tenant_assistant_behavior_policies
        (tenant_id,version,mode,greeting,social,clarification,no_evidence,handoff,custom_instructions,updated_by)
        VALUES (${tenantId},${version},${policy.mode},${policy.greeting},${policy.social},${policy.clarification},${policy.no_evidence},${policy.handoff},${policy.custom_instructions},${actor.userId})
        ON CONFLICT (tenant_id) DO UPDATE SET version=EXCLUDED.version,mode=EXCLUDED.mode,greeting=EXCLUDED.greeting,social=EXCLUDED.social,
          clarification=EXCLUDED.clarification,no_evidence=EXCLUDED.no_evidence,handoff=EXCLUDED.handoff,
          custom_instructions=EXCLUDED.custom_instructions,updated_by=EXCLUDED.updated_by,updated_at=CURRENT_TIMESTAMP RETURNING *`;
      await sql`INSERT INTO audit_logs (tenant_id,actor_type,actor_id,action,target_type,target_id,previous_state,new_state,request_id)
        VALUES (${tenantId},'tenant_user',${actor.userId},'assistant_behavior.updated','tenant',${tenantId},
          ${sql.json(previous || {})},${sql.json({ version, mode: policy.mode, greeting: policy.greeting, social: policy.social, clarification: policy.clarification, no_evidence: policy.no_evidence, handoff: policy.handoff })},${actor.requestId.slice(0,100)||null})`;
      return map(row);
    });
  }
}
