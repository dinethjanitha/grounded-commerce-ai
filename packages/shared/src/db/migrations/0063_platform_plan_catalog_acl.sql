-- Restore least-privilege application access for the Module 8.2 catalog.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_saas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON platform_plan_catalog TO ai_saas_app;
    GRANT SELECT, INSERT, UPDATE ON platform_plan_prices TO ai_saas_app;
  END IF;
END $$;
