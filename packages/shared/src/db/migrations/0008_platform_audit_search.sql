-- =================================================================
-- PLATFORM AUDIT SEARCH
-- Server-side filters and resolved actor/tenant context for the full
-- platform audit workspace.
-- =================================================================

CREATE OR REPLACE FUNCTION platform_search_audit_logs(
    p_tenant_id UUID, p_actor_type TEXT, p_action TEXT, p_search TEXT,
    p_limit INTEGER, p_offset INTEGER
)
RETURNS TABLE (
    id UUID, tenant_id UUID, tenant_name TEXT, tenant_domain TEXT,
    actor_type VARCHAR(20), actor_id UUID, actor_email TEXT, action VARCHAR(100),
    target_type VARCHAR(50), target_id UUID, previous_state JSONB, new_state JSONB,
    ip_address INET, request_id VARCHAR(100), reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE, total_count BIGINT
)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
    SELECT a.id, a.tenant_id, t.name::TEXT, t.domain::TEXT, a.actor_type, a.actor_id,
        CASE
            WHEN a.actor_type = 'platform_admin' THEN (SELECT p.email::TEXT FROM public.platform_admins p WHERE p.id = a.actor_id)
            WHEN a.actor_type = 'tenant_user' THEN (SELECT u.email::TEXT FROM public.users u WHERE u.id = a.actor_id)
            ELSE NULL
        END AS actor_email,
        a.action, a.target_type, a.target_id, a.previous_state, a.new_state,
        a.ip_address, a.request_id, a.reason, a.created_at, COUNT(*) OVER()
    FROM public.audit_logs a
    LEFT JOIN public.tenants t ON t.id = a.tenant_id
    WHERE platform_admin_is_authorized()
      AND (p_tenant_id IS NOT NULL OR platform_admin_has_role(ARRAY['superadmin', 'admin']::TEXT[]))
      AND (p_tenant_id IS NULL OR a.tenant_id = p_tenant_id)
      AND (COALESCE(p_actor_type, '') = '' OR a.actor_type = p_actor_type)
      AND (COALESCE(p_action, '') = '' OR a.action ILIKE '%' || p_action || '%')
      AND (
        COALESCE(p_search, '') = '' OR a.action ILIKE '%' || p_search || '%'
        OR a.target_type ILIKE '%' || p_search || '%'
        OR COALESCE(a.reason, '') ILIKE '%' || p_search || '%'
        OR COALESCE(a.request_id, '') ILIKE '%' || p_search || '%'
        OR COALESCE(t.name, '') ILIKE '%' || p_search || '%'
        OR COALESCE(t.domain, '') ILIKE '%' || p_search || '%'
      )
    ORDER BY a.created_at DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0);
$$;
REVOKE ALL ON FUNCTION platform_search_audit_logs(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC;
