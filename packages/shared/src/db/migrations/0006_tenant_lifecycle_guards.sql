-- =================================================================
-- TENANT LIFECYCLE TERMINAL-STATE AND NO-OP GUARDS
-- Migration 0006_tenant_lifecycle_guards.sql
-- =================================================================

CREATE OR REPLACE FUNCTION platform_set_tenant_status(p_tenant_id UUID, p_status TEXT, p_reason TEXT)
RETURNS TABLE (id UUID, status VARCHAR(20), auth_version INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    current_status TEXT;
BEGIN
    IF NOT platform_admin_is_authorized() THEN RAISE EXCEPTION 'platform administrator is not authorized'; END IF;
    IF p_status NOT IN ('active', 'suspended', 'closed') THEN RAISE EXCEPTION 'invalid tenant status'; END IF;

    SELECT t.status INTO current_status FROM public.tenants t WHERE t.id = p_tenant_id FOR UPDATE;
    IF current_status IS NULL THEN RETURN; END IF;
    IF current_status = 'closed' AND p_status <> 'closed' THEN RAISE EXCEPTION 'closed tenant cannot be reactivated'; END IF;
    IF current_status = p_status THEN RAISE EXCEPTION 'tenant already has the requested status'; END IF;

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
DECLARE
    current_plan TEXT;
    current_status TEXT;
BEGIN
    IF NOT platform_admin_is_authorized() THEN RAISE EXCEPTION 'platform administrator is not authorized'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.plan_entitlements p WHERE p.plan_tier = p_plan_tier) THEN
        RAISE EXCEPTION 'invalid plan tier';
    END IF;

    SELECT t.plan_tier, t.status INTO current_plan, current_status
    FROM public.tenants t WHERE t.id = p_tenant_id FOR UPDATE;
    IF current_status IS NULL THEN RETURN; END IF;
    IF current_status = 'closed' THEN RAISE EXCEPTION 'closed tenant plan cannot be changed'; END IF;
    IF current_plan = p_plan_tier THEN RAISE EXCEPTION 'tenant already has the requested plan'; END IF;

    RETURN QUERY
    UPDATE public.tenants t SET plan_tier = p_plan_tier,
        auth_version = t.auth_version + 1, updated_at = CURRENT_TIMESTAMP
    WHERE t.id = p_tenant_id
    RETURNING t.id, t.plan_tier, t.auth_version;
END;
$$;
REVOKE ALL ON FUNCTION platform_set_tenant_plan(UUID, TEXT) FROM PUBLIC;
