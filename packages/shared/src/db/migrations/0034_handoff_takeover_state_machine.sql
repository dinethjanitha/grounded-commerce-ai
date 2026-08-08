-- Module 5.5: authoritative handoff/takeover transitions, replayable idempotency,
-- transfer intent, and encrypted bounded handback context.
ALTER TABLE conversations
  ADD COLUMN takeover_state VARCHAR(24) NOT NULL DEFAULT 'bot_active',
  ADD COLUMN takeover_state_version BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN handback_memory_ciphertext TEXT,
  ADD COLUMN handback_memory_encryption_version SMALLINT,
  ADD COLUMN handback_memory_created_at TIMESTAMPTZ,
  ADD COLUMN handback_memory_author_id UUID,
  ADD CONSTRAINT conversations_takeover_state_check CHECK (takeover_state IN ('bot_active','handoff_requested','queued','assigned','human_takeover','resolved')),
  ADD CONSTRAINT conversations_takeover_version_check CHECK (takeover_state_version >= 0),
  ADD CONSTRAINT conversations_handback_memory_check CHECK (
    (handback_memory_ciphertext IS NULL AND handback_memory_encryption_version IS NULL AND handback_memory_created_at IS NULL AND handback_memory_author_id IS NULL)
    OR (handback_memory_ciphertext IS NOT NULL AND handback_memory_encryption_version = 1 AND handback_memory_created_at IS NOT NULL)
  ),
  ADD CONSTRAINT conversations_handback_author_fkey FOREIGN KEY (tenant_id,handback_memory_author_id) REFERENCES users(tenant_id,id) ON DELETE SET NULL;

UPDATE conversations SET takeover_state = CASE
  WHEN lifecycle_status='resolved' THEN 'resolved'
  WHEN handling_mode='human_takeover' THEN 'human_takeover'
  WHEN handoff_status='assigned' THEN 'assigned'
  WHEN handoff_status='queued' THEN 'queued'
  WHEN handoff_status='requested' THEN 'handoff_requested'
  ELSE 'bot_active' END;

CREATE TABLE takeover_transition_operations (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  action_type VARCHAR(32) NOT NULL CHECK (action_type IN ('accept','decline','snooze','resume','transfer','resolve','reopen','return_to_ai')),
  conversation_id UUID NOT NULL,
  actor_user_id UUID NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  response_payload JSONB NOT NULL CHECK (jsonb_typeof(response_payload)='object'),
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,actor_user_id) REFERENCES users(tenant_id,id) ON DELETE RESTRICT
);

CREATE TABLE conversation_transfer_intents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL,
  from_assignment_id UUID NOT NULL,
  target_queue_id UUID NOT NULL,
  target_agent_profile_id UUID,
  replacement_assignment_id UUID,
  status VARCHAR(20) NOT NULL CHECK (status IN ('pending','completed','failed','expired','cancelled')),
  operation_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  safe_reason_code VARCHAR(50),
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id,id), UNIQUE (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,from_assignment_id) REFERENCES conversation_assignments(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,target_queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,target_agent_profile_id) REFERENCES agent_operational_profiles(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,replacement_assignment_id) REFERENCES conversation_assignments(tenant_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX transfer_one_pending_per_conversation ON conversation_transfer_intents(tenant_id,conversation_id) WHERE status='pending';
CREATE INDEX transfer_expiry_idx ON conversation_transfer_intents(tenant_id,status,expires_at);

DO $$ DECLARE t TEXT; BEGIN
  FOR t IN SELECT unnest(ARRAY['takeover_transition_operations','conversation_transfer_intents']) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I_tenant_isolation ON %I FOR ALL USING (tenant_id=NULLIF(current_setting(''app.current_tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting(''app.current_tenant_id'',true),'''')::uuid)',t,t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION reject_takeover_operation_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'takeover transition operations are immutable' USING ERRCODE='55000'; END $$;
REVOKE ALL ON FUNCTION reject_takeover_operation_mutation() FROM PUBLIC;
CREATE TRIGGER takeover_operations_append_only BEFORE UPDATE OR DELETE ON takeover_transition_operations FOR EACH ROW EXECUTE FUNCTION reject_takeover_operation_mutation();

REVOKE ALL ON takeover_transition_operations,conversation_transfer_intents FROM PUBLIC;
