-- Tenant-owned Meta WhatsApp Cloud connections. Access tokens are encrypted
-- application secrets; this table never exposes them through API projections.
CREATE TABLE tenant_whatsapp_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL DEFAULT 'meta_whatsapp' CHECK (provider = 'meta_whatsapp'),
    business_account_id VARCHAR(128) NOT NULL,
    phone_number_id VARCHAR(128) NOT NULL UNIQUE,
    display_phone_number VARCHAR(64),
    verified_name VARCHAR(200),
    access_token_ciphertext TEXT NOT NULL,
    token_expires_at TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','disconnected','error')),
    webhook_verified_at TIMESTAMPTZ,
    last_error_code VARCHAR(80),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT tenant_whatsapp_connections_creator_fkey FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id) ON DELETE SET NULL,
    CONSTRAINT tenant_whatsapp_connections_updater_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX tenant_whatsapp_connections_tenant_idx ON tenant_whatsapp_connections(tenant_id, status, updated_at DESC);
ALTER TABLE tenant_whatsapp_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_whatsapp_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_whatsapp_connections ON tenant_whatsapp_connections
  FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_whatsapp_connections TO ai_saas_app;
  END IF;
END $$;

-- Webhook routing is the one cross-tenant lookup required before a tenant
-- transaction exists. The function returns only an opaque tenant/connection
-- identifier and is intentionally not executable by public callers.
CREATE OR REPLACE FUNCTION resolve_whatsapp_connection(p_phone_number_id TEXT)
RETURNS TABLE(tenant_id UUID, connection_id UUID, status TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
  SELECT tenant_id, id, status::text
  FROM public.tenant_whatsapp_connections
  WHERE phone_number_id = p_phone_number_id
  LIMIT 2;
$$;
REVOKE ALL ON FUNCTION resolve_whatsapp_connection(TEXT) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT EXECUTE ON FUNCTION resolve_whatsapp_connection(TEXT) TO ai_saas_app;
  END IF;
END $$;
