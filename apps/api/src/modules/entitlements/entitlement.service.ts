import { withTenantContext } from '@ai-saas/shared';

export class EntitlementError extends Error { constructor(public readonly code: string, public readonly statusCode = 403) { super(code); this.name = 'EntitlementError'; } }

export interface TenantEntitlements { plan_tier: string; subscription_status: string | null; trial_ends_at: string | null; features: Record<string, boolean>; max_users: number; max_api_keys: number; max_documents: number; storage_bytes: number; monthly_messages: number; }

export class EntitlementService {
  static async resolve(tenantId: string): Promise<TenantEntitlements> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT COALESCE(s.plan_tier, t.plan_tier) AS plan_tier, t.status AS tenant_status, p.features, p.max_users, p.max_api_keys, p.max_documents, p.storage_bytes, p.monthly_messages, s.status AS subscription_status, s.trial_ends_at FROM tenants t LEFT JOIN LATERAL (SELECT plan_tier, status, trial_ends_at FROM tenant_subscriptions WHERE tenant_id=t.id ORDER BY created_at DESC LIMIT 1) s ON TRUE JOIN plan_entitlements p ON p.plan_tier=COALESCE(s.plan_tier,t.plan_tier) WHERE t.id=${tenantId}`;
      if (!row || row.tenant_status !== 'active') throw new EntitlementError('TENANT_SUSPENDED');
      if (row.subscription_status === 'trialing' && row.trial_ends_at && new Date(row.trial_ends_at).getTime() <= Date.now()) throw new EntitlementError('TRIAL_EXPIRED', 402);
      if (row.subscription_status === 'expired' || row.subscription_status === 'canceled') throw new EntitlementError('SUBSCRIPTION_INACTIVE', 402);
      return row;
    });
  }
  static async requireFeature(tenantId: string, feature: string) { const ent = await this.resolve(tenantId); if (ent.features?.[feature] !== true) throw new EntitlementError('FEATURE_NOT_INCLUDED'); return ent; }
}
