-- Module 5.8: separate, audited and replayable tenant supervisor operations.
CREATE TABLE conversation_supervisor_operations (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  actor_user_id UUID NOT NULL,
  action_type VARCHAR(40) NOT NULL CHECK (action_type IN ('assign','reassign','force_takeover','force_resolve','force_return_to_ai','recover','change_queue','change_priority','change_deadline')),
  reason_code VARCHAR(40) NOT NULL CHECK (reason_code IN ('CUSTOMER_SAFETY','AGENT_UNAVAILABLE','MEMBERSHIP_CHANGED','QUEUE_CORRECTION','SLA_INTERVENTION','CUSTOMER_REQUEST','OPERATIONAL_RECOVERY','OTHER')),
  reason_ciphertext TEXT NOT NULL,
  reason_encryption_version SMALLINT NOT NULL DEFAULT 1 CHECK (reason_encryption_version=1),
  request_fingerprint VARCHAR(64) NOT NULL CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  response_payload JSONB NOT NULL CHECK (jsonb_typeof(response_payload)='object'),
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,actor_user_id) REFERENCES users(tenant_id,id) ON DELETE RESTRICT
);
CREATE INDEX supervisor_operation_timeline_idx ON conversation_supervisor_operations(tenant_id,conversation_id,created_at DESC);
ALTER TABLE conversation_supervisor_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_supervisor_operations FORCE ROW LEVEL SECURITY;
CREATE POLICY conversation_supervisor_operations_tenant_isolation ON conversation_supervisor_operations FOR ALL
  USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE OR REPLACE FUNCTION reject_supervisor_operation_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'supervisor operations are immutable' USING ERRCODE='55000'; END $$;
REVOKE ALL ON FUNCTION reject_supervisor_operation_mutation() FROM PUBLIC;
CREATE TRIGGER supervisor_operations_append_only BEFORE UPDATE OR DELETE ON conversation_supervisor_operations FOR EACH ROW EXECUTE FUNCTION reject_supervisor_operation_mutation();
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT SELECT,INSERT ON conversation_supervisor_operations TO ai_saas_app; END IF; END $$;
REVOKE ALL ON conversation_supervisor_operations FROM PUBLIC;
