CREATE TABLE tenant_handoff_policies (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  config JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config)='object'),
  updated_by UUID, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id,updated_by) REFERENCES users(tenant_id,id) ON DELETE SET NULL
);
CREATE TABLE conversation_handoff_trigger_state (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, conversation_id UUID NOT NULL,
  consecutive_low_confidence INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_low_confidence BETWEEN 0 AND 10),
  consecutive_no_evidence INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_no_evidence BETWEEN 0 AND 10),
  retrieval_failure_count INTEGER NOT NULL DEFAULT 0 CHECK (retrieval_failure_count BETWEEN 0 AND 10),
  generation_failure_count INTEGER NOT NULL DEFAULT 0 CHECK (generation_failure_count BETWEEN 0 AND 10),
  last_successful_grounded_turn TIMESTAMPTZ, last_trigger VARCHAR(40), last_request TIMESTAMPTZ, cooldown_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (tenant_id,conversation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE
);
ALTER TABLE tenant_handoff_policies ENABLE ROW LEVEL SECURITY; ALTER TABLE tenant_handoff_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_handoff_policies_isolation ON tenant_handoff_policies FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
ALTER TABLE conversation_handoff_trigger_state ENABLE ROW LEVEL SECURITY; ALTER TABLE conversation_handoff_trigger_state FORCE ROW LEVEL SECURITY;
CREATE POLICY conversation_handoff_trigger_state_isolation ON conversation_handoff_trigger_state FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
