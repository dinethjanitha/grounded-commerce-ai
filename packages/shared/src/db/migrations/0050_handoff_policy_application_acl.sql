-- Handoff policy reads and audited owner/admin updates are application operations.
-- Deletion remains restricted to authoritative tenant lifecycle cascades.
REVOKE ALL ON tenant_handoff_policies FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT SELECT,INSERT,UPDATE ON tenant_handoff_policies TO ai_saas_app;
    REVOKE DELETE ON tenant_handoff_policies FROM ai_saas_app;
  END IF;
END $$;
