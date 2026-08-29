-- Reconcile the application role grant for the tenant behavior policy table.
DO $$
DECLARE app_role TEXT := current_setting('app.application_role', true);
BEGIN
  IF app_role IS NULL OR app_role = '' THEN app_role := 'ai_saas_app'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON tenant_assistant_behavior_policies TO %I', app_role);
  END IF;
END $$;
