-- Tenant-configurable conversation behavior. Safety, authorization, grounding,
-- citations, and tool permissions remain platform-controlled.
CREATE TABLE tenant_assistant_behavior_policies (
    tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    mode VARCHAR(20) NOT NULL DEFAULT 'hybrid' CHECK (mode IN ('hybrid','agent_led')),
    greeting VARCHAR(20) NOT NULL DEFAULT 'agent' CHECK (greeting IN ('agent','template','disabled')),
    social VARCHAR(20) NOT NULL DEFAULT 'agent' CHECK (social IN ('agent','template','disabled')),
    clarification VARCHAR(20) NOT NULL DEFAULT 'template' CHECK (clarification IN ('agent','template','disabled')),
    no_evidence VARCHAR(20) NOT NULL DEFAULT 'template' CHECK (no_evidence IN ('agent','template','disabled')),
    handoff VARCHAR(20) NOT NULL DEFAULT 'template' CHECK (handoff IN ('agent','template','disabled')),
    custom_instructions VARCHAR(2000) NOT NULL DEFAULT '',
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT tenant_assistant_behavior_policies_actor_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id) ON DELETE SET NULL
);

ALTER TABLE tenant_assistant_behavior_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_assistant_behavior_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_assistant_behavior ON tenant_assistant_behavior_policies
  FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON tenant_assistant_behavior_policies TO ai_saas_app;
  END IF;
END $$;
