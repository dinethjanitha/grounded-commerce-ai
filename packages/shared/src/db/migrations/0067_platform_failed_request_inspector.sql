CREATE OR REPLACE FUNCTION platform_failed_request_inspector(p_limit INTEGER DEFAULT 50)
RETURNS TABLE(operation_id UUID, tenant_id UUID, status VARCHAR, error_code VARCHAR, provider VARCHAR, model VARCHAR, latency_ms INTEGER, created_at TIMESTAMPTZ)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
  SELECT l.operation_id, l.tenant_id, l.status, COALESCE(l.error_code, u.failure_code), u.provider, u.model, u.latency_ms, l.created_at
  FROM public.usage_request_ledger l LEFT JOIN public.usage_logs u ON u.tenant_id=l.tenant_id AND u.request_ledger_id=l.id
  WHERE l.status='failed' OR u.status IN ('provider_error','invalid_output')
  ORDER BY l.created_at DESC LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100);
$$;
REVOKE ALL ON FUNCTION platform_failed_request_inspector(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_failed_request_inspector(INTEGER) TO ai_saas_app;
