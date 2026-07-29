-- =================================================================
-- PLATFORM ADMINISTRATOR USER MANAGEMENT
-- Three-level platform RBAC, single-use staff activation, protected
-- MFA recovery, final-superadmin safeguards, and platform auditing.
-- =================================================================

ALTER TABLE platform_admins DROP CONSTRAINT IF EXISTS platform_admins_role_check;
ALTER TABLE platform_admins ADD CONSTRAINT platform_admins_role_check
    CHECK (role IN ('superadmin', 'admin', 'support'));
ALTER TABLE platform_admins ADD COLUMN IF NOT EXISTS mfa_reset_required BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS platform_admin_invitations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(30) NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    mfa_secret VARCHAR(128) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    invited_by UUID NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT platform_admin_invitations_role_check CHECK (role IN ('superadmin', 'admin', 'support')),
    CONSTRAINT platform_admin_invitations_status_check CHECK (status IN ('pending', 'accepted', 'revoked', 'expired'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_admin_pending_invitation_email
    ON platform_admin_invitations (LOWER(email)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_platform_admin_invitations_created
    ON platform_admin_invitations (created_at DESC);

CREATE TABLE IF NOT EXISTS platform_admin_mfa_resets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform_admin_id UUID NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
    token_hash CHAR(64) UNIQUE NOT NULL,
    mfa_secret VARCHAR(128) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    requested_by UUID NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    completed_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT platform_admin_mfa_resets_status_check CHECK (status IN ('pending', 'completed', 'revoked', 'expired'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_admin_pending_mfa_reset
    ON platform_admin_mfa_resets (platform_admin_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS platform_email_outbox (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    recipient VARCHAR(255) NOT NULL,
    template VARCHAR(60) NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    provider_message_id VARCHAR(255),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    sent_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT platform_email_outbox_status_check CHECK (status IN ('pending', 'sent', 'failed'))
);
CREATE INDEX IF NOT EXISTS idx_platform_email_outbox_pending
    ON platform_email_outbox (status, created_at) WHERE status <> 'sent';

CREATE OR REPLACE FUNCTION platform_admin_has_role(p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.platform_admins
        WHERE id = NULLIF(current_setting('app.current_platform_admin_id', true), '')::uuid
          AND is_active = TRUE AND role = ANY(p_roles)
    );
$$;
REVOKE ALL ON FUNCTION platform_admin_has_role(TEXT[]) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_admin_is_authorized()
RETURNS BOOLEAN
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT platform_admin_has_role(ARRAY['superadmin', 'admin', 'support']::TEXT[]);
$$;
REVOKE ALL ON FUNCTION platform_admin_is_authorized() FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_admin_can_operate()
RETURNS BOOLEAN
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT platform_admin_has_role(ARRAY['superadmin', 'admin']::TEXT[]);
$$;
REVOKE ALL ON FUNCTION platform_admin_can_operate() FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_set_tenant_status(p_tenant_id UUID, p_status TEXT, p_reason TEXT)
RETURNS TABLE (id UUID, status VARCHAR(20), auth_version INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE current_status TEXT;
BEGIN
    IF NOT platform_admin_can_operate() THEN RAISE EXCEPTION 'platform administrator is not authorized'; END IF;
    IF p_status NOT IN ('active', 'suspended', 'closed') THEN RAISE EXCEPTION 'invalid tenant status'; END IF;
    SELECT t.status INTO current_status FROM public.tenants t WHERE t.id = p_tenant_id FOR UPDATE;
    IF current_status IS NULL THEN RETURN; END IF;
    IF current_status = 'closed' AND p_status <> 'closed' THEN RAISE EXCEPTION 'closed tenant cannot be reactivated'; END IF;
    IF current_status = p_status THEN RAISE EXCEPTION 'tenant already has the requested status'; END IF;
    RETURN QUERY UPDATE public.tenants t SET
        status = p_status, auth_version = t.auth_version + 1,
        suspended_at = CASE WHEN p_status = 'suspended' THEN CURRENT_TIMESTAMP ELSE NULL END,
        suspended_reason = CASE WHEN p_status = 'suspended' THEN NULLIF(TRIM(p_reason), '') ELSE NULL END,
        closed_at = CASE WHEN p_status = 'closed' THEN CURRENT_TIMESTAMP ELSE t.closed_at END,
        updated_at = CURRENT_TIMESTAMP
    WHERE t.id = p_tenant_id RETURNING t.id, t.status, t.auth_version;
END;
$$;
REVOKE ALL ON FUNCTION platform_set_tenant_status(UUID, TEXT, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_set_tenant_plan(p_tenant_id UUID, p_plan_tier TEXT)
RETURNS TABLE (id UUID, plan_tier VARCHAR(50), auth_version INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE current_plan TEXT; current_status TEXT;
BEGIN
    IF NOT platform_admin_can_operate() THEN RAISE EXCEPTION 'platform administrator is not authorized'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.plan_entitlements p WHERE p.plan_tier = p_plan_tier) THEN RAISE EXCEPTION 'invalid plan tier'; END IF;
    SELECT t.plan_tier, t.status INTO current_plan, current_status FROM public.tenants t WHERE t.id = p_tenant_id FOR UPDATE;
    IF current_status IS NULL THEN RETURN; END IF;
    IF current_status = 'closed' THEN RAISE EXCEPTION 'closed tenant plan cannot be changed'; END IF;
    IF current_plan = p_plan_tier THEN RAISE EXCEPTION 'tenant already has the requested plan'; END IF;
    RETURN QUERY UPDATE public.tenants t SET plan_tier = p_plan_tier,
        auth_version = t.auth_version + 1, updated_at = CURRENT_TIMESTAMP
    WHERE t.id = p_tenant_id RETURNING t.id, t.plan_tier, t.auth_version;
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
    WHERE platform_admin_is_authorized()
      AND (p_tenant_id IS NOT NULL OR platform_admin_has_role(ARRAY['superadmin', 'admin']::TEXT[]))
      AND (p_tenant_id IS NULL OR a.tenant_id = p_tenant_id)
    ORDER BY a.created_at DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0);
$$;
REVOKE ALL ON FUNCTION platform_list_audit_logs(UUID, INTEGER, INTEGER) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_write_staff_audit(
    p_action TEXT, p_target_type TEXT, p_target_id UUID, p_previous JSONB, p_next JSONB,
    p_ip_address TEXT, p_request_id TEXT, p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE actor UUID;
BEGIN
    IF NOT platform_admin_has_role(ARRAY['superadmin']::TEXT[]) THEN RAISE EXCEPTION 'superadmin access is required'; END IF;
    actor := NULLIF(current_setting('app.current_platform_admin_id', true), '')::uuid;
    INSERT INTO public.audit_logs (
        tenant_id, actor_type, actor_id, action, target_type, target_id,
        previous_state, new_state, ip_address, request_id, reason
    ) VALUES (
        NULL, 'platform_admin', actor, p_action, p_target_type, p_target_id,
        p_previous, p_next, NULLIF(p_ip_address, '')::inet, NULLIF(p_request_id, ''), p_reason
    );
END;
$$;
REVOKE ALL ON FUNCTION platform_write_staff_audit(TEXT, TEXT, UUID, JSONB, JSONB, TEXT, TEXT, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform_write_identity_audit(
    p_actor_id UUID, p_action TEXT, p_previous JSONB, p_next JSONB, p_ip_address TEXT, p_request_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF p_action NOT IN ('platform_admin.invitation_accepted', 'platform_admin.mfa_reset_completed')
       OR NOT EXISTS (SELECT 1 FROM public.platform_admins WHERE id = p_actor_id) THEN
        RAISE EXCEPTION 'identity audit operation is not authorized';
    END IF;
    INSERT INTO public.audit_logs (
        tenant_id, actor_type, actor_id, action, target_type, target_id,
        previous_state, new_state, ip_address, request_id
    ) VALUES (
        NULL, 'platform_admin', p_actor_id, p_action, 'platform_admin', p_actor_id,
        p_previous, p_next, NULLIF(p_ip_address, '')::inet, NULLIF(p_request_id, '')
    );
END;
$$;
REVOKE ALL ON FUNCTION platform_write_identity_audit(UUID, TEXT, JSONB, JSONB, TEXT, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION guard_platform_admin_lifecycle()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'platform administrators cannot be hard-deleted'; END IF;
    IF OLD.role = 'superadmin' AND OLD.is_active = TRUE
       AND (NEW.role <> 'superadmin' OR NEW.is_active = FALSE) THEN
        PERFORM pg_advisory_xact_lock(hashtext('platform-final-superadmin'));
        IF NOT EXISTS (
            SELECT 1 FROM public.platform_admins
            WHERE id <> OLD.id AND role = 'superadmin' AND is_active = TRUE
        ) THEN RAISE EXCEPTION 'the final active superadmin cannot be removed'; END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS platform_admin_lifecycle_guard ON platform_admins;
CREATE TRIGGER platform_admin_lifecycle_guard
    BEFORE UPDATE OF role, is_active OR DELETE ON platform_admins
    FOR EACH ROW EXECUTE FUNCTION guard_platform_admin_lifecycle();
