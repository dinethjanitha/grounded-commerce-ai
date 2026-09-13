-- Module 9.9/9.11: tenant-isolated, append-only agent run and step telemetry.
CREATE TABLE agent_runtime_runs (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  operation_id UUID NOT NULL,
  request_id VARCHAR(200) NOT NULL,
  mode VARCHAR(30) NOT NULL CHECK (mode IN ('legacy','agent_v2_shadow','agent_v2_canary','agent_v2')),
  status VARCHAR(20) NOT NULL DEFAULT 'started' CHECK (status IN ('started','completed','failed','cancelled','stale')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, run_id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX agent_runtime_runs_operation_idx ON agent_runtime_runs(tenant_id, operation_id, started_at DESC);

CREATE TABLE agent_runtime_steps (
  tenant_id UUID NOT NULL,
  run_id UUID NOT NULL,
  step_id UUID NOT NULL,
  step_number INTEGER NOT NULL CHECK (step_number > 0 AND step_number <= 20),
  kind VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL,
  provider VARCHAR(120),
  model VARCHAR(200),
  purpose VARCHAR(64),
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  cost_usd NUMERIC(20,12),
  cost_status VARCHAR(20),
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  error_code VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, run_id, step_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES agent_runtime_runs(tenant_id,run_id) ON DELETE CASCADE
);
CREATE INDEX agent_runtime_steps_timeline_idx ON agent_runtime_steps(tenant_id, run_id, step_number);

ALTER TABLE agent_runtime_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runtime_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_runtime_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runtime_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_runtime_runs_tenant_isolation ON agent_runtime_runs FOR ALL
  USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY agent_runtime_steps_tenant_isolation ON agent_runtime_steps FOR ALL
  USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);

CREATE OR REPLACE FUNCTION reject_agent_runtime_telemetry_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'agent runtime telemetry is immutable' USING ERRCODE='55000'; END $$;
REVOKE ALL ON FUNCTION reject_agent_runtime_telemetry_mutation() FROM PUBLIC;
CREATE TRIGGER agent_runtime_steps_append_only BEFORE UPDATE OR DELETE ON agent_runtime_steps FOR EACH ROW EXECUTE FUNCTION reject_agent_runtime_telemetry_mutation();
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT SELECT,INSERT,UPDATE ON agent_runtime_runs TO ai_saas_app; GRANT SELECT,INSERT ON agent_runtime_steps TO ai_saas_app; END IF; END $$;
REVOKE ALL ON agent_runtime_runs FROM PUBLIC;
REVOKE ALL ON agent_runtime_steps FROM PUBLIC;

CREATE OR REPLACE FUNCTION recover_stale_agent_runtime_runs(p_stale_after_seconds INTEGER DEFAULT 300)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE changed INTEGER;
BEGIN
  UPDATE public.agent_runtime_runs SET status='stale', completed_at=CURRENT_TIMESTAMP
  WHERE status='started' AND started_at < CURRENT_TIMESTAMP - make_interval(secs => LEAST(GREATEST(COALESCE(p_stale_after_seconds,300),30),86400));
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END $$;
REVOKE ALL ON FUNCTION recover_stale_agent_runtime_runs(INTEGER) FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT EXECUTE ON FUNCTION recover_stale_agent_runtime_runs(INTEGER) TO ai_saas_app; END IF; END $$;
