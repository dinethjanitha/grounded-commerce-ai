-- =================================================================
-- MODULE 2.5 TENANT CONTROL PLANE
-- Tenant lifecycle, company members, invitations, plan entitlements,
-- platform administration, immediate authorization checks, and auditing.
-- =================================================================

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS auth_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS suspended_reason TEXT,
    ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS auth_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMP WITH TIME ZONE;

UPDATE users SET role = 'owner' WHERE role = 'admin';

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_status_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_status_check
    CHECK (status IN ('onboarding', 'active', 'suspended', 'closed'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('owner', 'admin', 'agent', 'viewer'));

CREATE TABLE IF NOT EXISTS plan_entitlements (
    plan_tier VARCHAR(50) PRIMARY KEY,
    max_users INTEGER NOT NULL CHECK (max_users > 0),
    max_api_keys INTEGER NOT NULL CHECK (max_api_keys > 0),
    max_documents INTEGER NOT NULL CHECK (max_documents > 0),
    storage_bytes BIGINT NOT NULL CHECK (storage_bytes > 0),
    requests_per_minute INTEGER NOT NULL CHECK (requests_per_minute > 0),
    monthly_messages INTEGER NOT NULL CHECK (monthly_messages > 0),
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO plan_entitlements (
    plan_tier, max_users, max_api_keys, max_documents, storage_bytes,
    requests_per_minute, monthly_messages, features
) VALUES
    ('starter', 5, 5, 100, 1073741824, 60, 1000,
        '{"google_auth": true, "whatsapp": false, "live_agents": false, "custom_branding": false}'::jsonb),
    ('pro', 25, 25, 1000, 10737418240, 300, 10000,
        '{"google_auth": true, "whatsapp": true, "live_agents": true, "custom_branding": true}'::jsonb),
    ('enterprise', 250, 250, 10000, 107374182400, 600, 100000,
        '{"google_auth": true, "whatsapp": true, "live_agents": true, "custom_branding": true}'::jsonb)
ON CONFLICT (plan_tier) DO UPDATE SET
    max_users = EXCLUDED.max_users,
    max_api_keys = EXCLUDED.max_api_keys,
    max_documents = EXCLUDED.max_documents,
    storage_bytes = EXCLUDED.storage_bytes,
    requests_per_minute = EXCLUDED.requests_per_minute,
    monthly_messages = EXCLUDED.monthly_messages,
    features = EXCLUDED.features,
    updated_at = CURRENT_TIMESTAMP;

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_plan_tier_fkey;
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_tier_fkey
    FOREIGN KEY (plan_tier) REFERENCES plan_entitlements(plan_tier);

CREATE TABLE IF NOT EXISTS tenant_invitations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    invited_by UUID NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT tenant_invitations_role_check CHECK (role IN ('admin', 'agent', 'viewer')),
    CONSTRAINT tenant_invitations_status_check CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    CONSTRAINT tenant_invitations_tenant_inviter_fkey
        FOREIGN KEY (tenant_id, invited_by) REFERENCES users(tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_pending_invitation_email
    ON tenant_invitations (tenant_id, LOWER(email)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_tenant_invitations_tenant_created
    ON tenant_invitations (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_admins (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(30) NOT NULL DEFAULT 'superadmin',
    mfa_secret VARCHAR(128) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    auth_version INTEGER NOT NULL DEFAULT 1,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT platform_admins_role_check CHECK (role IN ('superadmin', 'support'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_admins_email_lower
    ON platform_admins (LOWER(email));

CREATE TABLE IF NOT EXISTS platform_refresh_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform_admin_id UUID NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
    token_hash CHAR(64) UNIQUE NOT NULL,
    jti UUID UNIQUE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_platform_refresh_tokens_admin_active
    ON platform_refresh_tokens (platform_admin_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    actor_type VARCHAR(20) NOT NULL,
    actor_id UUID,
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(50) NOT NULL,
    target_id UUID,
    previous_state JSONB,
    new_state JSONB,
    ip_address INET,
    request_id VARCHAR(100),
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT audit_logs_actor_type_check CHECK (actor_type IN ('tenant_user', 'platform_admin', 'system'))
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created
    ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
    ON audit_logs (actor_type, actor_id, created_at DESC);

ALTER TABLE tenant_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_tenant_invitations ON tenant_invitations;
CREATE POLICY tenant_isolation_tenant_invitations ON tenant_invitations
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_audit_logs ON audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP FUNCTION IF EXISTS get_auth_user_by_email(TEXT);
CREATE FUNCTION get_auth_user_by_email(p_email TEXT)
RETURNS TABLE (
    id UUID, tenant_id UUID, email VARCHAR(255), password_hash VARCHAR(255),
    full_name VARCHAR(255), role VARCHAR(50), is_active BOOLEAN,
    user_auth_version INTEGER, tenant_name VARCHAR(255), tenant_domain VARCHAR(255),
    tenant_vertical VARCHAR(50), tenant_plan_tier VARCHAR(50),
    tenant_custom_branding JSONB, tenant_status VARCHAR(20), tenant_auth_version INTEGER
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role,
        u.is_active, u.auth_version, t.name, t.domain, t.vertical, t.plan_tier,
        t.custom_branding, t.status, t.auth_version
    FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
    WHERE LOWER(u.email) = LOWER(p_email)
    LIMIT 1;
$$;
REVOKE ALL ON FUNCTION get_auth_user_by_email(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION get_access_context(p_user_id UUID, p_tenant_id UUID)
RETURNS TABLE (
    user_id UUID, tenant_id UUID, email VARCHAR(255), role VARCHAR(50),
    user_is_active BOOLEAN, user_auth_version INTEGER, tenant_status VARCHAR(20),
    tenant_auth_version INTEGER, plan_tier VARCHAR(50), requests_per_minute INTEGER
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT u.id, u.tenant_id, u.email, u.role, u.is_active, u.auth_version,
        t.status, t.auth_version, t.plan_tier, p.requests_per_minute
    FROM public.users u
    JOIN public.tenants t ON t.id = u.tenant_id
    JOIN public.plan_entitlements p ON p.plan_tier = t.plan_tier
    WHERE u.id = p_user_id AND u.tenant_id = p_tenant_id
    LIMIT 1;
$$;
REVOKE ALL ON FUNCTION get_access_context(UUID, UUID) FROM PUBLIC;

DROP FUNCTION IF EXISTS get_api_key_context(TEXT);
CREATE FUNCTION get_api_key_context(p_key_hash TEXT)
RETURNS TABLE (
    api_key_id UUID, tenant_id UUID, key_prefix VARCHAR(32), key_name VARCHAR(100),
    permissions JSONB, plan_tier VARCHAR(50), requests_per_minute INTEGER,
    tenant_status VARCHAR(20), is_active BOOLEAN, expires_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT k.id, k.tenant_id, k.key_prefix, k.name, k.permissions, t.plan_tier,
        p.requests_per_minute, t.status, k.is_active, k.expires_at, k.revoked_at
    FROM public.api_keys k
    JOIN public.tenants t ON t.id = k.tenant_id
    JOIN public.plan_entitlements p ON p.plan_tier = t.plan_tier
    WHERE k.key_hash = p_key_hash
    LIMIT 1;
$$;
REVOKE ALL ON FUNCTION get_api_key_context(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION get_invitation_context(p_token_hash TEXT)
RETURNS TABLE (id UUID, tenant_id UUID, email VARCHAR(255), role VARCHAR(50), status VARCHAR(20), expires_at TIMESTAMP WITH TIME ZONE)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT i.id, i.tenant_id, i.email, i.role, i.status, i.expires_at
    FROM public.tenant_invitations i WHERE i.token_hash = p_token_hash LIMIT 1;
$$;
REVOKE ALL ON FUNCTION get_invitation_context(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_admin_is_authorized()
RETURNS BOOLEAN
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.platform_admins
        WHERE id = NULLIF(current_setting('app.current_platform_admin_id', true), '')::uuid
          AND is_active = TRUE AND role = 'superadmin'
    );
$$;
REVOKE ALL ON FUNCTION platform_admin_is_authorized() FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_list_tenants(p_search TEXT, p_limit INTEGER, p_offset INTEGER)
RETURNS TABLE (
    id UUID, name VARCHAR(255), domain VARCHAR(255), vertical VARCHAR(50),
    plan_tier VARCHAR(50), status VARCHAR(20), user_count BIGINT,
    created_at TIMESTAMP WITH TIME ZONE, updated_at TIMESTAMP WITH TIME ZONE,
    total_count BIGINT
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT t.id, t.name, t.domain, t.vertical, t.plan_tier, t.status,
        COUNT(u.id), t.created_at, t.updated_at, COUNT(*) OVER()
    FROM public.tenants t
    LEFT JOIN public.users u ON u.tenant_id = t.id
    WHERE platform_admin_is_authorized()
      AND (COALESCE(p_search, '') = '' OR t.name ILIKE '%' || p_search || '%' OR t.domain ILIKE '%' || p_search || '%')
    GROUP BY t.id
    ORDER BY t.created_at DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0);
$$;
REVOKE ALL ON FUNCTION platform_list_tenants(TEXT, INTEGER, INTEGER) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_get_tenant(p_tenant_id UUID)
RETURNS TABLE (
    id UUID, name VARCHAR(255), domain VARCHAR(255), vertical VARCHAR(50),
    plan_tier VARCHAR(50), status VARCHAR(20), monthly_message_quota INTEGER,
    settings JSONB, custom_branding JSONB, suspended_at TIMESTAMP WITH TIME ZONE,
    suspended_reason TEXT, created_at TIMESTAMP WITH TIME ZONE, updated_at TIMESTAMP WITH TIME ZONE,
    user_count BIGINT, active_api_key_count BIGINT
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT t.id, t.name, t.domain, t.vertical, t.plan_tier, t.status,
        t.monthly_message_quota, t.settings, t.custom_branding, t.suspended_at,
        t.suspended_reason, t.created_at, t.updated_at,
        (SELECT COUNT(*) FROM public.users u WHERE u.tenant_id = t.id),
        (SELECT COUNT(*) FROM public.api_keys k WHERE k.tenant_id = t.id AND k.is_active AND k.revoked_at IS NULL)
    FROM public.tenants t
    WHERE platform_admin_is_authorized() AND t.id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION platform_get_tenant(UUID) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_set_tenant_status(p_tenant_id UUID, p_status TEXT, p_reason TEXT)
RETURNS TABLE (id UUID, status VARCHAR(20), auth_version INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT platform_admin_is_authorized() THEN RAISE EXCEPTION 'platform administrator is not authorized'; END IF;
    IF p_status NOT IN ('active', 'suspended', 'closed') THEN RAISE EXCEPTION 'invalid tenant status'; END IF;
    RETURN QUERY
    UPDATE public.tenants t SET
        status = p_status,
        auth_version = t.auth_version + 1,
        suspended_at = CASE WHEN p_status = 'suspended' THEN CURRENT_TIMESTAMP ELSE NULL END,
        suspended_reason = CASE WHEN p_status = 'suspended' THEN NULLIF(TRIM(p_reason), '') ELSE NULL END,
        closed_at = CASE WHEN p_status = 'closed' THEN CURRENT_TIMESTAMP ELSE t.closed_at END,
        updated_at = CURRENT_TIMESTAMP
    WHERE t.id = p_tenant_id
    RETURNING t.id, t.status, t.auth_version;
END;
$$;
REVOKE ALL ON FUNCTION platform_set_tenant_status(UUID, TEXT, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_set_tenant_plan(p_tenant_id UUID, p_plan_tier TEXT)
RETURNS TABLE (id UUID, plan_tier VARCHAR(50), auth_version INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT platform_admin_is_authorized() THEN RAISE EXCEPTION 'platform administrator is not authorized'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.plan_entitlements p WHERE p.plan_tier = p_plan_tier) THEN
        RAISE EXCEPTION 'invalid plan tier';
    END IF;
    RETURN QUERY
    UPDATE public.tenants t SET plan_tier = p_plan_tier,
        auth_version = t.auth_version + 1, updated_at = CURRENT_TIMESTAMP
    WHERE t.id = p_tenant_id
    RETURNING t.id, t.plan_tier, t.auth_version;
END;
$$;
REVOKE ALL ON FUNCTION platform_set_tenant_plan(UUID, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_list_audit_logs(p_tenant_id UUID, p_limit INTEGER, p_offset INTEGER)
RETURNS TABLE (
    id UUID, tenant_id UUID, actor_type VARCHAR(20), actor_id UUID, action VARCHAR(100),
    target_type VARCHAR(50), target_id UUID, previous_state JSONB, new_state JSONB,
    ip_address INET, request_id VARCHAR(100), reason TEXT, created_at TIMESTAMP WITH TIME ZONE,
    total_count BIGINT
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT a.id, a.tenant_id, a.actor_type, a.actor_id, a.action, a.target_type,
        a.target_id, a.previous_state, a.new_state, a.ip_address, a.request_id,
        a.reason, a.created_at, COUNT(*) OVER()
    FROM public.audit_logs a
    WHERE platform_admin_is_authorized() AND (p_tenant_id IS NULL OR a.tenant_id = p_tenant_id)
    ORDER BY a.created_at DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0);
$$;
REVOKE ALL ON FUNCTION platform_list_audit_logs(UUID, INTEGER, INTEGER) FROM PUBLIC;
