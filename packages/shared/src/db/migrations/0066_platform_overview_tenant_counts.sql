CREATE OR REPLACE FUNCTION platform_overview_tenant_counts()
RETURNS TABLE(total BIGINT, active BIGINT, suspended BIGINT, closed BIGINT)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$
  SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'active'), COUNT(*) FILTER (WHERE status = 'suspended'), COUNT(*) FILTER (WHERE status = 'closed')
  FROM public.tenants;
$$;
REVOKE ALL ON FUNCTION platform_overview_tenant_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_overview_tenant_counts() TO ai_saas_app;
