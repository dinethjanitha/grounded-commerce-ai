-- Modules 5.7/5.8 follow-up: application ACL reconciliation is deny-by-default.
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
  GRANT SELECT,INSERT ON conversation_claim_operations,human_message_operations,conversation_supervisor_operations TO ai_saas_app;
  GRANT SELECT,INSERT,UPDATE ON human_message_deliveries,human_message_delivery_attempts TO ai_saas_app;
END IF; END $$;
