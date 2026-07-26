-- =================================================================
-- MODULE 2 AUTHENTICATION SECURITY
-- API-key lifecycle, refresh-token rotation, and account uniqueness.
-- =================================================================

ALTER TABLE api_keys
    ALTER COLUMN key_prefix TYPE VARCHAR(32);

ALTER TABLE api_keys
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE api_keys
    ALTER COLUMN permissions SET NOT NULL,
    ALTER COLUMN permissions SET DEFAULT '["chat:write", "config:read"]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_api_keys_tenant_active
    ON api_keys (tenant_id, is_active)
    WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
    ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    jti UUID UNIQUE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    replaced_by_jti UUID,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT refresh_tokens_tenant_user_fkey
        FOREIGN KEY (tenant_id, user_id)
        REFERENCES users (tenant_id, id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_active
    ON refresh_tokens (tenant_id, user_id, expires_at)
    WHERE revoked_at IS NULL;

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_refresh_tokens ON refresh_tokens;
CREATE POLICY tenant_isolation_refresh_tokens ON refresh_tokens
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION get_api_key_context(p_key_hash TEXT)
RETURNS TABLE (
    api_key_id UUID,
    tenant_id UUID,
    key_prefix VARCHAR(32),
    key_name VARCHAR(100),
    permissions JSONB,
    plan_tier VARCHAR(50),
    is_active BOOLEAN,
    expires_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE SQL
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT
        k.id,
        k.tenant_id,
        k.key_prefix,
        k.name,
        k.permissions,
        t.plan_tier,
        k.is_active,
        k.expires_at,
        k.revoked_at
    FROM public.api_keys AS k
    JOIN public.tenants AS t ON t.id = k.tenant_id
    WHERE k.key_hash = p_key_hash
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION get_api_key_context(TEXT) FROM PUBLIC;
