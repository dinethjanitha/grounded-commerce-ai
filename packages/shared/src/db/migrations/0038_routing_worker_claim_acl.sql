-- Module 5.4 follow-up: the cross-tenant routing worker may discover tenant IDs
-- only through the bounded SECURITY DEFINER claim function.
DO $$
DECLARE app_role TEXT := current_setting('app.bootstrap_app_role', true);
BEGIN
  IF app_role IS NULL OR app_role = '' THEN app_role := 'ai_saas_app'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
    EXECUTE format('GRANT EXECUTE ON FUNCTION claim_routing_tenants(INTEGER) TO %I', app_role);
  END IF;
END $$;
