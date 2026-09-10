import { assistantProfileSchema, type AssistantProfile, withTenantContext } from '@ai-saas/shared';

const defaults = (companyName: string): AssistantProfile => assistantProfileSchema.parse({
  assistant_name: 'Assistant', company_identity: companyName, tone: 'friendly', response_length: 'balanced',
  welcome_enabled: true, welcome_message: 'Hello! How can I help today?', goodbye_enabled: true,
  goodbye_message: 'Thanks for chatting with us.', default_locale: 'en', supported_locales: ['en','si','si-Latn','ta','ta-Latn'],
  language_mode: 'follow_customer', secondary_locale: null, mix_intensity: 'light',
  sales_objective: 'assist', cta_wording: 'Would you like to view this option?',
  handoff_wording: 'I can request help from the team. Availability is not guaranteed.',
  enabled_capabilities: ['knowledge_search', 'product_comparison', 'handoff_request'],
});

function map(row: any): AssistantProfile {
  return assistantProfileSchema.parse({ assistant_name:row.assistant_name,company_identity:row.company_identity,tone:row.tone,response_length:row.response_length,
    welcome_enabled:row.welcome_enabled,welcome_message:row.welcome_message,goodbye_enabled:row.goodbye_enabled,goodbye_message:row.goodbye_message,
    default_locale:row.default_locale,supported_locales:row.supported_locales||['en'],language_mode:row.language_mode||'follow_customer',
    secondary_locale:row.secondary_locale||null,mix_intensity:row.mix_intensity||'light',sales_objective:row.sales_objective,cta_wording:row.cta_wording,
    handoff_wording:row.handoff_wording,enabled_capabilities:row.enabled_capabilities||[] });
}

export class AssistantProfileService {
  static async get(tenantId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT * FROM tenant_assistant_profiles WHERE tenant_id=${tenantId}`;
      if (row) return map(row);
      const [tenant] = await sql`SELECT name,settings FROM tenants WHERE id=${tenantId}`;
      return defaults(tenant?.name || 'Our company');
    });
  }

  static async update(tenantId: string, actor: { userId: string; requestId: string }, value: unknown) {
    const profile = assistantProfileSchema.parse(value);
    return withTenantContext(tenantId, async (sql: any) => {
      const [previous] = await sql`SELECT * FROM tenant_assistant_profiles WHERE tenant_id=${tenantId}`;
      const [row] = await sql`INSERT INTO tenant_assistant_profiles (tenant_id,assistant_name,company_identity,tone,response_length,
        welcome_enabled,welcome_message,goodbye_enabled,goodbye_message,default_locale,supported_locales,language_mode,secondary_locale,mix_intensity,sales_objective,cta_wording,handoff_wording,enabled_capabilities,updated_by)
        VALUES (${tenantId},${profile.assistant_name},${profile.company_identity},${profile.tone},${profile.response_length},${profile.welcome_enabled},${profile.welcome_message},
          ${profile.goodbye_enabled},${profile.goodbye_message},${profile.default_locale},${sql.json(profile.supported_locales)},${profile.language_mode},${profile.secondary_locale},${profile.mix_intensity},${profile.sales_objective},${profile.cta_wording},${profile.handoff_wording},${sql.json(profile.enabled_capabilities)},${actor.userId})
        ON CONFLICT (tenant_id) DO UPDATE SET assistant_name=EXCLUDED.assistant_name,company_identity=EXCLUDED.company_identity,tone=EXCLUDED.tone,
          response_length=EXCLUDED.response_length,welcome_enabled=EXCLUDED.welcome_enabled,welcome_message=EXCLUDED.welcome_message,goodbye_enabled=EXCLUDED.goodbye_enabled,
          goodbye_message=EXCLUDED.goodbye_message,default_locale=EXCLUDED.default_locale,supported_locales=EXCLUDED.supported_locales,language_mode=EXCLUDED.language_mode,
          secondary_locale=EXCLUDED.secondary_locale,mix_intensity=EXCLUDED.mix_intensity,sales_objective=EXCLUDED.sales_objective,
          cta_wording=EXCLUDED.cta_wording,handoff_wording=EXCLUDED.handoff_wording,enabled_capabilities=EXCLUDED.enabled_capabilities,updated_by=EXCLUDED.updated_by,updated_at=CURRENT_TIMESTAMP RETURNING *`;
      await sql`INSERT INTO audit_logs (tenant_id,actor_type,actor_id,action,target_type,target_id,previous_state,new_state,request_id)
        VALUES (${tenantId},'tenant_user',${actor.userId},'assistant_profile.updated','tenant',${tenantId},
          ${sql.json(previous ? { tone:previous.tone,response_length:previous.response_length,language_mode:previous.language_mode||'follow_customer',secondary_locale:previous.secondary_locale||null,mix_intensity:previous.mix_intensity||'light',sales_objective:previous.sales_objective } : {})},
          ${sql.json({ tone:profile.tone,response_length:profile.response_length,language_mode:profile.language_mode,secondary_locale:profile.secondary_locale,mix_intensity:profile.mix_intensity,sales_objective:profile.sales_objective,capabilities:profile.enabled_capabilities })},${actor.requestId.slice(0,100)||null})`;
      return map(row);
    });
  }
}
