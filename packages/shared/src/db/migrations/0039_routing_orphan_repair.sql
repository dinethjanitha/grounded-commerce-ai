-- Repair invalid tenant-owned rows left by historical live-test cleanup that
-- disabled foreign-key triggers before deleting test tenants.
DO $$
DECLARE target RECORD;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  FOR target IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'tenants'
  LOOP
    EXECUTE format(
      'DELETE FROM public.%I AS orphan WHERE NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id=orphan.tenant_id)',
      target.relname
    );
  END LOOP;
  PERFORM set_config('session_replication_role', 'origin', true);
END $$;

-- A tenant registry join makes the worker robust against impossible orphan
-- state without broadening its cross-tenant visibility.
CREATE OR REPLACE FUNCTION claim_routing_tenants(p_limit INTEGER DEFAULT 100)
RETURNS TABLE(tenant_id UUID) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 100 THEN RAISE EXCEPTION 'invalid routing tenant limit'; END IF;
  RETURN QUERY
    SELECT DISTINCT h.tenant_id
    FROM public.handoff_requests h
    JOIN public.tenants t ON t.id = h.tenant_id
    WHERE h.status IN ('requested','queued')
    ORDER BY h.tenant_id
    LIMIT p_limit;
END;
$$;
REVOKE ALL ON FUNCTION claim_routing_tenants(INTEGER) FROM PUBLIC;

DO $$
DECLARE app_role TEXT := current_setting('app.bootstrap_app_role', true);
BEGIN
  IF app_role IS NULL OR app_role = '' THEN app_role := 'ai_saas_app'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
    EXECUTE format('GRANT EXECUTE ON FUNCTION claim_routing_tenants(INTEGER) TO %I', app_role);
  END IF;
END $$;
