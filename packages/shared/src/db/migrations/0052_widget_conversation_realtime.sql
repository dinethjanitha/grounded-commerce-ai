-- Module 6.2: customer-only realtime tickets. Tickets are one-use, short-lived,
-- and bound to the anonymous widget session and one conversation.
CREATE TABLE widget_realtime_tickets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  installation_id UUID NOT NULL, session_id UUID NOT NULL, conversation_id UUID NOT NULL,
  ticket_hash CHAR(64) NOT NULL UNIQUE, origin TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT widget_rt_installation_fk FOREIGN KEY (tenant_id,installation_id) REFERENCES widget_installations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_rt_session_fk FOREIGN KEY (tenant_id,session_id) REFERENCES widget_anonymous_sessions(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_rt_conversation_fk FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX widget_rt_expiry_idx ON widget_realtime_tickets(tenant_id,expires_at) WHERE consumed_at IS NULL;
ALTER TABLE widget_realtime_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE widget_realtime_tickets FORCE ROW LEVEL SECURITY;
CREATE POLICY widget_rt_tenant_policy ON widget_realtime_tickets FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
REVOKE ALL ON widget_realtime_tickets FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT SELECT,INSERT,UPDATE ON widget_realtime_tickets TO ai_saas_app; END IF; END $$;
