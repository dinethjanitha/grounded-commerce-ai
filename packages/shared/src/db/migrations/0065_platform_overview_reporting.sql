-- Platform aggregate reporting must bypass tenant RLS through a narrowly scoped
-- security-definer function; no transcript or provider content is returned.
CREATE OR REPLACE FUNCTION platform_overview_activity()
RETURNS TABLE(requests BIGINT, completed BIGINT, failed BIGINT, average_latency_ms NUMERIC)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
  SELECT
    (SELECT COUNT(*) FROM public.usage_request_ledger WHERE created_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'),
    (SELECT COUNT(*) FROM public.usage_request_ledger WHERE status = 'completed' AND created_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'),
    (SELECT COUNT(*) FROM public.usage_request_ledger WHERE status = 'failed' AND created_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'),
    COALESCE((SELECT AVG(latency_ms) FROM public.usage_logs WHERE created_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'), 0)::NUMERIC;
$$;
REVOKE ALL ON FUNCTION platform_overview_activity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_overview_activity() TO ai_saas_app;
