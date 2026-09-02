CREATE TABLE tenant_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_tier VARCHAR(50) NOT NULL REFERENCES plan_entitlements(plan_tier), status VARCHAR(20) NOT NULL CHECK (status IN ('trialing','active','expired','canceled')),
  trial_started_at TIMESTAMPTZ, trial_ends_at TIMESTAMPTZ, current_period_start TIMESTAMPTZ, current_period_end TIMESTAMPTZ,
  granted_by UUID REFERENCES platform_admins(id) ON DELETE SET NULL, trial_reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((status = 'trialing' AND trial_started_at IS NOT NULL AND trial_ends_at IS NOT NULL AND trial_ends_at > trial_started_at) OR status <> 'trialing')
);
CREATE UNIQUE INDEX tenant_subscriptions_current_uq ON tenant_subscriptions(tenant_id) WHERE status IN ('trialing','active');
CREATE INDEX tenant_subscriptions_expiry_idx ON tenant_subscriptions(status, trial_ends_at);
ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY; ALTER TABLE tenant_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_subscription_isolation ON tenant_subscriptions FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid OR platform_admin_is_authorized()) WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid OR platform_admin_is_authorized());
GRANT SELECT, INSERT, UPDATE ON tenant_subscriptions TO ai_saas_app;
