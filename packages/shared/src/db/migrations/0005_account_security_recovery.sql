-- =================================================================
-- MODULE 2.6 ACCOUNT SECURITY AND RECOVERY
-- Email verification, password reset, MFA, lockout, sessions, events,
-- and a durable transactional email outbox.
-- =================================================================

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT;

UPDATE users SET email_verified_at = COALESCE(email_verified_at, created_at);

ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent TEXT,
    ADD COLUMN IF NOT EXISTS device_name VARCHAR(255);

CREATE TABLE IF NOT EXISTS auth_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    purpose VARCHAR(30) NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT auth_tokens_purpose_check CHECK (purpose IN ('email_verification', 'password_reset', 'mfa_login')),
    CONSTRAINT auth_tokens_tenant_user_fkey FOREIGN KEY (tenant_id, user_id)
        REFERENCES users(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_active
    ON auth_tokens (tenant_id, user_id, purpose, expires_at) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS auth_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID,
    event_type VARCHAR(60) NOT NULL,
    success BOOLEAN NOT NULL,
    ip_address INET,
    user_agent TEXT,
    request_id VARCHAR(100),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_auth_events_tenant_created ON auth_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_events_user_created ON auth_events (tenant_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS email_outbox (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    recipient VARCHAR(255) NOT NULL,
    template VARCHAR(60) NOT NULL,
    payload JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    provider_message_id VARCHAR(255),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    sent_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT email_outbox_status_check CHECK (status IN ('pending', 'sent', 'failed'))
);
CREATE INDEX IF NOT EXISTS idx_email_outbox_pending ON email_outbox (status, created_at) WHERE status <> 'sent';

ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE auth_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_events FORCE ROW LEVEL SECURITY;
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_outbox FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_auth_tokens ON auth_tokens FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_auth_events ON auth_events FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_email_outbox ON email_outbox FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP FUNCTION IF EXISTS get_auth_user_by_email(TEXT);
CREATE FUNCTION get_auth_user_by_email(p_email TEXT)
RETURNS TABLE (
    id UUID, tenant_id UUID, email VARCHAR(255), password_hash VARCHAR(255),
    full_name VARCHAR(255), role VARCHAR(50), is_active BOOLEAN,
    user_auth_version INTEGER, email_verified_at TIMESTAMP WITH TIME ZONE,
    failed_login_attempts INTEGER, locked_until TIMESTAMP WITH TIME ZONE,
    mfa_enabled BOOLEAN, mfa_secret_encrypted TEXT,
    tenant_name VARCHAR(255), tenant_domain VARCHAR(255), tenant_vertical VARCHAR(50),
    tenant_plan_tier VARCHAR(50), tenant_custom_branding JSONB,
    tenant_status VARCHAR(20), tenant_auth_version INTEGER
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role,
        u.is_active, u.auth_version, u.email_verified_at, u.failed_login_attempts,
        u.locked_until, u.mfa_enabled, u.mfa_secret_encrypted,
        t.name, t.domain, t.vertical, t.plan_tier, t.custom_branding, t.status, t.auth_version
    FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
    WHERE LOWER(u.email) = LOWER(p_email) LIMIT 1;
$$;
REVOKE ALL ON FUNCTION get_auth_user_by_email(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION get_auth_token_context(p_token_hash TEXT, p_purpose TEXT)
RETURNS TABLE (
    id UUID, tenant_id UUID, user_id UUID, email VARCHAR(255), purpose VARCHAR(30),
    expires_at TIMESTAMP WITH TIME ZONE, used_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT a.id, a.tenant_id, a.user_id, u.email, a.purpose, a.expires_at, a.used_at
    FROM public.auth_tokens a JOIN public.users u ON u.id = a.user_id AND u.tenant_id = a.tenant_id
    WHERE a.token_hash = p_token_hash AND a.purpose = p_purpose LIMIT 1;
$$;
REVOKE ALL ON FUNCTION get_auth_token_context(TEXT, TEXT) FROM PUBLIC;
