-- Module 8.2: commercial plan catalog and immutable price history.
CREATE TABLE platform_plan_catalog (
    plan_tier VARCHAR(50) PRIMARY KEY REFERENCES plan_entitlements(plan_tier),
    display_name VARCHAR(120) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','private','archived')),
    trial_days INTEGER NOT NULL DEFAULT 0 CHECK (trial_days >= 0 AND trial_days <= 365),
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE platform_plan_prices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_tier VARCHAR(50) NOT NULL REFERENCES platform_plan_catalog(plan_tier),
    currency CHAR(3) NOT NULL CHECK (currency = upper(currency)),
    monthly_price NUMERIC(20,12) NOT NULL CHECK (monthly_price >= 0),
    annual_price NUMERIC(20,12) NOT NULL CHECK (annual_price >= 0),
    effective_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to TIMESTAMPTZ,
    created_by UUID REFERENCES platform_admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE UNIQUE INDEX platform_plan_prices_current_uq ON platform_plan_prices(plan_tier) WHERE effective_to IS NULL;
CREATE INDEX platform_plan_catalog_order_idx ON platform_plan_catalog(status, display_order, plan_tier);
ALTER TABLE platform_plan_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_plan_catalog FORCE ROW LEVEL SECURITY;
ALTER TABLE platform_plan_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_plan_prices FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_plan_catalog_access ON platform_plan_catalog FOR ALL USING (platform_admin_is_authorized()) WITH CHECK (platform_admin_is_authorized());
CREATE POLICY platform_plan_prices_access ON platform_plan_prices FOR ALL USING (platform_admin_is_authorized()) WITH CHECK (platform_admin_is_authorized());
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON platform_plan_catalog TO ai_saas_app;
    GRANT SELECT, INSERT, UPDATE ON platform_plan_prices TO ai_saas_app;
  END IF;
END $$;
