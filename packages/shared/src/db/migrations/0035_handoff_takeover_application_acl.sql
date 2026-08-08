-- Module 5.5 follow-up: least-privilege application ACLs for state-machine tables.
DO $$
DECLARE app_role TEXT := current_setting('app.bootstrap_app_role', true);
BEGIN
  IF app_role IS NULL OR app_role = '' THEN app_role := 'ai_saas_app'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
    EXECUTE format('GRANT SELECT,INSERT ON takeover_transition_operations TO %I', app_role);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON conversation_transfer_intents TO %I', app_role);
  END IF;
END $$;
