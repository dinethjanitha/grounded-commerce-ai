-- Restore application-role access for WhatsApp tables after the central
-- privilege reconciler revokes and reapplies its least-privilege grants.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_saas_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_whatsapp_connections TO ai_saas_app;
        GRANT SELECT, INSERT, UPDATE ON whatsapp_outbound_deliveries TO ai_saas_app;
    END IF;
END $$;
