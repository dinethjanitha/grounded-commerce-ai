-- Module 4.7: controlled assistant and sales orchestration state.
CREATE TABLE tenant_assistant_profiles (
    tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    assistant_name VARCHAR(80) NOT NULL DEFAULT 'Assistant',
    company_identity VARCHAR(300) NOT NULL DEFAULT 'Our company',
    tone VARCHAR(20) NOT NULL DEFAULT 'friendly',
    response_length VARCHAR(20) NOT NULL DEFAULT 'balanced',
    welcome_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    welcome_message VARCHAR(500) NOT NULL DEFAULT 'Hello! How can I help today?',
    goodbye_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    goodbye_message VARCHAR(500) NOT NULL DEFAULT 'Thanks for chatting with us.',
    default_locale VARCHAR(10) NOT NULL DEFAULT 'en',
    supported_locales JSONB NOT NULL DEFAULT '["en"]'::jsonb,
    sales_objective VARCHAR(20) NOT NULL DEFAULT 'assist',
    cta_wording VARCHAR(200) NOT NULL DEFAULT 'Would you like to view this option?',
    handoff_wording VARCHAR(300) NOT NULL DEFAULT 'I can request help from the team. Availability is not guaranteed.',
    enabled_capabilities JSONB NOT NULL DEFAULT '["knowledge_search","product_comparison","handoff_request"]'::jsonb,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT tenant_assistant_profiles_actor_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id) ON DELETE SET NULL,
    CONSTRAINT tenant_assistant_profiles_tone_check CHECK (tone IN ('professional','friendly','warm','concise')),
    CONSTRAINT tenant_assistant_profiles_length_check CHECK (response_length IN ('short','balanced','detailed')),
    CONSTRAINT tenant_assistant_profiles_objective_check CHECK (sales_objective IN ('assist','recommend','convert'))
);

CREATE TABLE conversation_agent_states (
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL,
    sales_stage VARCHAR(30) NOT NULL DEFAULT 'new',
    last_intent VARCHAR(40),
    last_confidence NUMERIC(5,4),
    next_action VARCHAR(40),
    customer_context_ciphertext TEXT,
    encryption_version SMALLINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retention_expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (tenant_id, conversation_id),
    CONSTRAINT conversation_agent_states_conversation_fkey FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversation_agent_states_stage_check CHECK (sales_stage IN ('new','discovery','qualified','recommendation','consideration','conversion_ready','support','handoff','closed')),
    CONSTRAINT conversation_agent_states_confidence_check CHECK (last_confidence IS NULL OR (last_confidence >= 0 AND last_confidence <= 1)),
    CONSTRAINT conversation_agent_states_encryption_check CHECK (encryption_version = 1)
);

CREATE TABLE assistant_turn_decisions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL, operation_id UUID NOT NULL, customer_message_id UUID NOT NULL,
    assistant_message_id UUID, contract_version VARCHAR(40) NOT NULL, turn_kind VARCHAR(30) NOT NULL,
    intent VARCHAR(40) NOT NULL, confidence NUMERIC(5,4) NOT NULL, sales_stage VARCHAR(30) NOT NULL,
    next_action VARCHAR(40) NOT NULL, policy_metadata JSONB NOT NULL, safe_diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, retention_expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT assistant_turn_decisions_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT assistant_turn_decisions_operation_unique UNIQUE (tenant_id, operation_id),
    CONSTRAINT assistant_turn_decisions_conversation_fkey FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT assistant_turn_decisions_customer_message_fkey FOREIGN KEY (tenant_id, customer_message_id) REFERENCES messages(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT assistant_turn_decisions_assistant_message_fkey FOREIGN KEY (tenant_id, assistant_message_id) REFERENCES messages(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT assistant_turn_decisions_confidence_check CHECK (confidence >= 0 AND confidence <= 1)
);

CREATE TABLE conversion_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL, operation_id UUID NOT NULL, turn_decision_id UUID NOT NULL,
    event_type VARCHAR(40) NOT NULL, sales_stage VARCHAR(30) NOT NULL, safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, retention_expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT conversion_events_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT conversion_events_operation_type_unique UNIQUE (tenant_id, operation_id, event_type),
    CONSTRAINT conversion_events_conversation_fkey FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversion_events_decision_fkey FOREIGN KEY (tenant_id, turn_decision_id) REFERENCES assistant_turn_decisions(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversion_events_type_check CHECK (event_type IN ('cta_presented','product_recommended','comparison_presented','handoff_requested'))
);

CREATE INDEX idx_agent_states_retention ON conversation_agent_states(retention_expires_at);
CREATE INDEX idx_turn_decisions_retention ON assistant_turn_decisions(retention_expires_at);
CREATE INDEX idx_turn_decisions_timeline ON assistant_turn_decisions(tenant_id, conversation_id, created_at DESC);
CREATE INDEX idx_conversion_events_retention ON conversion_events(retention_expires_at);
CREATE INDEX idx_conversion_events_timeline ON conversion_events(tenant_id, conversation_id, created_at DESC);

CREATE OR REPLACE FUNCTION reject_orchestration_history_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('app.conversation_purge', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'orchestration history is append-only' USING ERRCODE = '55000';
END; $$;
REVOKE ALL ON FUNCTION reject_orchestration_history_mutation() FROM PUBLIC;
CREATE TRIGGER assistant_turn_decisions_append_only BEFORE UPDATE OR DELETE ON assistant_turn_decisions FOR EACH ROW EXECUTE FUNCTION reject_orchestration_history_mutation();
CREATE TRIGGER conversion_events_append_only BEFORE UPDATE OR DELETE ON conversion_events FOR EACH ROW EXECUTE FUNCTION reject_orchestration_history_mutation();

ALTER TABLE tenant_assistant_profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE tenant_assistant_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE conversation_agent_states ENABLE ROW LEVEL SECURITY; ALTER TABLE conversation_agent_states FORCE ROW LEVEL SECURITY;
ALTER TABLE assistant_turn_decisions ENABLE ROW LEVEL SECURITY; ALTER TABLE assistant_turn_decisions FORCE ROW LEVEL SECURITY;
ALTER TABLE conversion_events ENABLE ROW LEVEL SECURITY; ALTER TABLE conversion_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_assistant_profiles ON tenant_assistant_profiles FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY tenant_isolation_agent_states ON conversation_agent_states FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY tenant_isolation_turn_decisions ON assistant_turn_decisions FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY tenant_isolation_conversion_events ON conversion_events FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
