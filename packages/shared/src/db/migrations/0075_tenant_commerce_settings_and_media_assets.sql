-- =================================================================
-- Migration: 0075_tenant_commerce_settings_and_media_assets.sql
-- Description: Adds tenant-isolated commerce checkout configuration and
-- unified media asset storage for products, FAQs, and documents.
-- =================================================================

-- 1. Tenant Commerce & Order-Taking Settings Table
CREATE TABLE IF NOT EXISTS tenant_commerce_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  currency VARCHAR(3) NOT NULL DEFAULT 'LKR',
  enabled_payment_methods JSONB NOT NULL DEFAULT '["bank_transfer", "cod"]'::jsonb,
  required_checkout_fields JSONB NOT NULL DEFAULT '["customer_name", "shipping_address", "shipping_city", "shipping_phone"]'::jsonb,
  custom_checkout_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  delivery_fee_colombo NUMERIC(10,2) NOT NULL DEFAULT 250.00,
  delivery_fee_outstation NUMERIC(10,2) NOT NULL DEFAULT 350.00,
  free_delivery_threshold NUMERIC(10,2) NULL,
  delivery_coverage VARCHAR(32) NOT NULL DEFAULT 'islandwide',
  high_value_threshold NUMERIC(10,2) NOT NULL DEFAULT 25000.00,
  special_instructions TEXT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT check_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT check_delivery_coverage CHECK (delivery_coverage IN ('islandwide', 'colombo_only', 'custom'))
);

-- 2. Tenant Media Assets Storage Table (Direct Uploads for Products, FAQs, Documents)
CREATE TABLE IF NOT EXISTS tenant_media_assets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  storage_path TEXT NOT NULL,
  public_url TEXT NOT NULL,
  asset_kind VARCHAR(32) NOT NULL DEFAULT 'product',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT check_asset_kind CHECK (asset_kind IN ('product', 'faq', 'document', 'general'))
);

CREATE INDEX IF NOT EXISTS idx_media_assets_tenant_kind 
  ON tenant_media_assets (tenant_id, asset_kind, created_at DESC);

-- 3. Row-Level Security (RLS)
ALTER TABLE tenant_commerce_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_commerce_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE tenant_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_media_assets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_commerce_settings ON tenant_commerce_settings;
CREATE POLICY tenant_isolation_commerce_settings ON tenant_commerce_settings
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_media_assets ON tenant_media_assets;
CREATE POLICY tenant_isolation_media_assets ON tenant_media_assets
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

-- 4. Application Role Permissions
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_saas_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_commerce_settings TO ai_saas_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_media_assets TO ai_saas_app;
    END IF;
END $$;
