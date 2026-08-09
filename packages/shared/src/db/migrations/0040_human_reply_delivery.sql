-- Module 5.7: replayable human replies and authoritative outbound delivery state.
CREATE TABLE conversation_claim_operations (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  actor_user_id UUID NOT NULL,
  response_payload JSONB NOT NULL CHECK (jsonb_typeof(response_payload)='object'),
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,actor_user_id) REFERENCES users(tenant_id,id) ON DELETE RESTRICT
);

CREATE TABLE human_message_operations (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  message_id UUID NOT NULL,
  actor_user_id UUID NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  response_payload JSONB NOT NULL CHECK (jsonb_typeof(response_payload)='object'),
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,assignment_id) REFERENCES conversation_assignments(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,message_id) REFERENCES messages(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,actor_user_id) REFERENCES users(tenant_id,id) ON DELETE RESTRICT
);

CREATE TABLE human_message_deliveries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL,
  message_id UUID NOT NULL,
  channel VARCHAR(20) NOT NULL CHECK (channel IN ('playground','web','whatsapp')),
  state VARCHAR(24) NOT NULL CHECK (state IN ('pending','processing','delivered','retry_scheduled','permanently_failed','cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
  next_attempt_at TIMESTAMPTZ,
  processing_started_at TIMESTAMPTZ,
  provider_message_id VARCHAR(255),
  safe_error_code VARCHAR(50),
  delivered_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id,id), UNIQUE (tenant_id,message_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,message_id) REFERENCES messages(tenant_id,id) ON DELETE CASCADE,
  CHECK ((state='delivered')=(delivered_at IS NOT NULL)),
  CHECK (safe_error_code IS NULL OR safe_error_code IN ('ADAPTER_UNAVAILABLE','TEMPORARY_PROVIDER_FAILURE','PERMANENT_PROVIDER_FAILURE','DELIVERY_TIMEOUT','INVALID_DESTINATION','CANCELLED'))
);

CREATE TABLE human_message_delivery_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  delivery_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 10),
  state VARCHAR(24) NOT NULL CHECK (state IN ('processing','delivered','retry_scheduled','permanently_failed','cancelled')),
  safe_error_code VARCHAR(50),
  provider_message_id VARCHAR(255),
  started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id,id), UNIQUE (tenant_id,delivery_id,attempt_number),
  FOREIGN KEY (tenant_id,delivery_id) REFERENCES human_message_deliveries(tenant_id,id) ON DELETE CASCADE
);

CREATE INDEX human_delivery_due_idx ON human_message_deliveries(tenant_id,state,next_attempt_at,created_at);
CREATE INDEX human_delivery_attempt_timeline_idx ON human_message_delivery_attempts(tenant_id,delivery_id,attempt_number DESC);

DO $$ DECLARE t TEXT; BEGIN
  FOR t IN SELECT unnest(ARRAY['conversation_claim_operations','human_message_operations','human_message_deliveries','human_message_delivery_attempts']) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I_tenant_isolation ON %I FOR ALL USING (tenant_id=NULLIF(current_setting(''app.current_tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting(''app.current_tenant_id'',true),'''')::uuid)',t,t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION reject_human_message_operation_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'human message operations are immutable' USING ERRCODE='55000'; END $$;
REVOKE ALL ON FUNCTION reject_human_message_operation_mutation() FROM PUBLIC;
CREATE TRIGGER human_message_operations_append_only BEFORE UPDATE OR DELETE ON human_message_operations FOR EACH ROW EXECUTE FUNCTION reject_human_message_operation_mutation();
CREATE TRIGGER conversation_claim_operations_append_only BEFORE UPDATE OR DELETE ON conversation_claim_operations FOR EACH ROW EXECUTE FUNCTION reject_human_message_operation_mutation();

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
  GRANT SELECT,INSERT ON conversation_claim_operations,human_message_operations,human_message_delivery_attempts TO ai_saas_app;
  GRANT SELECT,INSERT,UPDATE ON human_message_deliveries TO ai_saas_app;
END IF; END $$;
REVOKE ALL ON conversation_claim_operations,human_message_operations,human_message_deliveries,human_message_delivery_attempts FROM PUBLIC;
