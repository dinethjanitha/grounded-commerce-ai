-- Module 6.1: tenant widget installations and anonymous web sessions.

CREATE TABLE widget_installations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    label VARCHAR(120) NOT NULL,
    key_lookup_hash CHAR(64) NOT NULL UNIQUE,
    public_key_prefix VARCHAR(20) NOT NULL,
    allowed_origins TEXT[] NOT NULL,
    public_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    contract_version VARCHAR(20) NOT NULL DEFAULT 'widget-v1',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    revoked_at TIMESTAMPTZ,
    created_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    rotated_at TIMESTAMPTZ,
    retention_expires_at TIMESTAMPTZ,
    CONSTRAINT widget_installations_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT widget_installations_created_by_fkey FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    CONSTRAINT widget_installations_updated_by_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id),
    CONSTRAINT widget_installations_label_check CHECK (length(btrim(label)) BETWEEN 1 AND 120),
    CONSTRAINT widget_installations_hash_check CHECK (key_lookup_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT widget_installations_prefix_check CHECK (public_key_prefix ~ '^wpk_[A-Za-z0-9_-]{6,16}$'),
    CONSTRAINT widget_installations_origins_check CHECK (cardinality(allowed_origins) BETWEEN 1 AND 50),
    CONSTRAINT widget_installations_config_check CHECK (jsonb_typeof(public_config) = 'object')
);
CREATE INDEX widget_installations_tenant_created_idx ON widget_installations(tenant_id, created_at DESC);
CREATE INDEX widget_installations_tenant_state_idx ON widget_installations(tenant_id, enabled, revoked_at);

CREATE TABLE widget_anonymous_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    installation_id UUID NOT NULL,
    customer_id UUID NOT NULL,
    identity_id UUID NOT NULL,
    normalized_origin TEXT NOT NULL,
    credential_hash CHAR(64) NOT NULL UNIQUE,
    previous_credential_hash CHAR(64),
    previous_valid_until TIMESTAMPTZ,
    bootstrap_id_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    rotated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    idle_expires_at TIMESTAMPTZ NOT NULL,
    absolute_expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    retention_expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT widget_sessions_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT widget_sessions_tenant_installation_fkey FOREIGN KEY (tenant_id, installation_id) REFERENCES widget_installations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT widget_sessions_tenant_customer_fkey FOREIGN KEY (tenant_id, customer_id) REFERENCES conversation_customers(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT widget_sessions_tenant_identity_fkey FOREIGN KEY (tenant_id, identity_id) REFERENCES conversation_identities(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT widget_sessions_bootstrap_unique UNIQUE (tenant_id, installation_id, normalized_origin, bootstrap_id_hash),
    CONSTRAINT widget_sessions_expiry_check CHECK (idle_expires_at <= absolute_expires_at AND retention_expires_at >= absolute_expires_at),
    CONSTRAINT widget_sessions_hash_check CHECK (credential_hash ~ '^[0-9a-f]{64}$' AND bootstrap_id_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX widget_sessions_tenant_installation_idx ON widget_anonymous_sessions(tenant_id, installation_id, created_at DESC);
CREATE INDEX widget_sessions_tenant_expiry_idx ON widget_anonymous_sessions(tenant_id, retention_expires_at);
CREATE INDEX widget_sessions_tenant_customer_idx ON widget_anonymous_sessions(tenant_id, customer_id);

CREATE OR REPLACE FUNCTION prevent_widget_tenant_change() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.tenant_id <> OLD.tenant_id THEN RAISE EXCEPTION 'tenant ownership is immutable' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER widget_installations_tenant_immutable BEFORE UPDATE ON widget_installations FOR EACH ROW EXECUTE FUNCTION prevent_widget_tenant_change();
CREATE TRIGGER widget_sessions_tenant_immutable BEFORE UPDATE ON widget_anonymous_sessions FOR EACH ROW EXECUTE FUNCTION prevent_widget_tenant_change();

ALTER TABLE widget_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE widget_installations FORCE ROW LEVEL SECURITY;
ALTER TABLE widget_anonymous_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE widget_anonymous_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY widget_installations_tenant_policy ON widget_installations
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY widget_sessions_tenant_policy ON widget_anonymous_sessions
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

-- Public discovery can only resolve an active installation for one exact normalized origin.
CREATE OR REPLACE FUNCTION resolve_public_widget_installation(p_key_hash TEXT, p_origin TEXT)
RETURNS TABLE (installation_id UUID, tenant_id UUID, company_name TEXT, contract_version TEXT, public_config JSONB)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT wi.id, wi.tenant_id, t.name::text, wi.contract_version::text, wi.public_config
  FROM public.widget_installations wi
  JOIN public.tenants t ON t.id = wi.tenant_id
  WHERE wi.key_lookup_hash = p_key_hash
    AND p_origin = ANY(wi.allowed_origins)
    AND wi.enabled AND wi.revoked_at IS NULL
    AND t.status IN ('active', 'onboarding')
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION resolve_widget_anonymous_session(p_credential_hash TEXT, p_origin TEXT)
RETURNS TABLE (session_id UUID, installation_id UUID, tenant_id UUID, customer_id UUID, identity_id UUID, normalized_origin TEXT)
LANGUAGE sql SECURITY DEFINER VOLATILE
SET search_path = pg_catalog, public
AS $$
  UPDATE public.widget_anonymous_sessions ws
  SET last_seen_at=CURRENT_TIMESTAMP,
      idle_expires_at=LEAST(ws.absolute_expires_at,CURRENT_TIMESTAMP+INTERVAL '30 minutes')
  FROM public.widget_installations wi, public.tenants t
  WHERE ws.installation_id=wi.id AND ws.tenant_id=wi.tenant_id AND t.id=ws.tenant_id
    AND ws.normalized_origin=p_origin AND ws.revoked_at IS NULL
    AND ws.idle_expires_at>CURRENT_TIMESTAMP AND ws.absolute_expires_at>CURRENT_TIMESTAMP
    AND (ws.credential_hash=p_credential_hash OR (ws.previous_credential_hash=p_credential_hash AND ws.previous_valid_until>CURRENT_TIMESTAMP))
    AND wi.enabled AND wi.revoked_at IS NULL AND p_origin=ANY(wi.allowed_origins)
    AND t.status IN ('active','onboarding')
  RETURNING ws.id,ws.installation_id,ws.tenant_id,ws.customer_id,ws.identity_id,ws.normalized_origin
$$;

REVOKE ALL ON widget_installations, widget_anonymous_sessions FROM PUBLIC;
REVOKE ALL ON FUNCTION resolve_public_widget_installation(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION resolve_widget_anonymous_session(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION prevent_widget_tenant_change() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON widget_installations, widget_anonymous_sessions TO ai_saas_app;
    GRANT EXECUTE ON FUNCTION resolve_public_widget_installation(TEXT, TEXT) TO ai_saas_app;
    GRANT EXECUTE ON FUNCTION resolve_widget_anonymous_session(TEXT, TEXT) TO ai_saas_app;
  END IF;
END $$;
