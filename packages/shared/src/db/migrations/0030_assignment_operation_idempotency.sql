CREATE TABLE assignment_operation_keys (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  action_type VARCHAR(40) NOT NULL CHECK (action_type IN ('handoff_request','assignment_offer','assignment_accept','assignment_decline','assignment_release','assignment_transfer','assignment_expire')),
  entity_id UUID NOT NULL,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id,operation_id)
);
ALTER TABLE assignment_operation_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_operation_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY assignment_operation_keys_tenant_isolation ON assignment_operation_keys FOR ALL
  USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);

CREATE OR REPLACE FUNCTION reject_assignment_history_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('declined','released','transferred','expired','cancelled') THEN
    RAISE EXCEPTION 'terminal assignment history is immutable' USING ERRCODE='55000';
  END IF;
  IF NEW.tenant_id<>OLD.tenant_id OR NEW.conversation_id<>OLD.conversation_id OR NEW.agent_profile_id<>OLD.agent_profile_id OR NEW.operation_id<>OLD.operation_id THEN
    RAISE EXCEPTION 'assignment ownership and identity are immutable' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION reject_assignment_history_mutation() FROM PUBLIC;
CREATE TRIGGER assignment_history_immutable BEFORE UPDATE ON conversation_assignments FOR EACH ROW EXECUTE FUNCTION reject_assignment_history_mutation();

CREATE OR REPLACE FUNCTION reject_tenant_ownership_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tenant_id<>OLD.tenant_id THEN RAISE EXCEPTION 'tenant ownership is immutable' USING ERRCODE='55000'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION reject_tenant_ownership_change() FROM PUBLIC;
DO $$ DECLARE t TEXT; BEGIN FOR t IN SELECT unnest(ARRAY['conversation_queues','queue_agent_eligibility','handoff_requests','conversation_internal_notes','conversation_tags']) LOOP EXECUTE format('CREATE TRIGGER %I_tenant_immutable BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION reject_tenant_ownership_change()',t,t); END LOOP; END $$;
