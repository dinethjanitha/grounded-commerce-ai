-- =================================================================
-- MODULE 4.6 CONVERSATION CORE
-- PostgreSQL is authoritative. Redis contains rebuildable hot state only.
-- Message/summary payloads are encrypted by the application before storage.
-- =================================================================

UPDATE conversations SET channel = 'web' WHERE channel = 'widget';
UPDATE conversations SET status = 'bot_active' WHERE status IS NULL;

CREATE TABLE conversation_customers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    display_name VARCHAR(255),
    locale VARCHAR(10) NOT NULL DEFAULT 'en',
    retention_expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT conversation_customers_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT conversation_customers_locale_check CHECK (locale ~ '^[A-Za-z]{2}(-[A-Za-z]{2})?$')
);

CREATE TABLE conversation_identities (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    channel VARCHAR(20) NOT NULL,
    tenant_user_id UUID,
    external_lookup_hash VARCHAR(128),
    retention_expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT conversation_identities_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT conversation_identities_tenant_customer_fkey FOREIGN KEY (tenant_id, customer_id)
        REFERENCES conversation_customers(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversation_identities_tenant_user_fkey FOREIGN KEY (tenant_id, tenant_user_id)
        REFERENCES users(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversation_identities_channel_check CHECK (channel IN ('playground', 'web', 'whatsapp')),
    CONSTRAINT conversation_identities_playground_check CHECK (
        (channel = 'playground' AND tenant_user_id IS NOT NULL AND external_lookup_hash IS NULL)
        OR (channel <> 'playground' AND tenant_user_id IS NULL AND external_lookup_hash IS NOT NULL)
    )
);
CREATE UNIQUE INDEX conversation_identities_tenant_channel_user_unique
    ON conversation_identities(tenant_id, channel, tenant_user_id) WHERE tenant_user_id IS NOT NULL;
CREATE UNIQUE INDEX conversation_identities_tenant_channel_external_unique
    ON conversation_identities(tenant_id, channel, external_lookup_hash) WHERE external_lookup_hash IS NOT NULL;

ALTER TABLE conversations
    ADD COLUMN customer_id UUID,
    ADD COLUMN identity_id UUID,
    ADD COLUMN created_by_user_id UUID,
    ADD COLUMN lifecycle_status VARCHAR(20) NOT NULL DEFAULT 'open',
    ADD COLUMN handling_mode VARCHAR(20) NOT NULL DEFAULT 'bot_active',
    ADD COLUMN locale VARCHAR(10) NOT NULL DEFAULT 'en',
    ADD COLUMN title VARCHAR(255),
    ADD COLUMN next_sequence BIGINT NOT NULL DEFAULT 1,
    ADD COLUMN generation_status VARCHAR(20) NOT NULL DEFAULT 'completed',
    ADD COLUMN active_operation_id UUID,
    ADD COLUMN active_generation_started_at TIMESTAMPTZ,
    ADD COLUMN last_message_at TIMESTAMPTZ,
    ADD COLUMN retention_expires_at TIMESTAMPTZ DEFAULT (CURRENT_TIMESTAMP + INTERVAL '90 days'),
    ADD COLUMN deletion_requested_at TIMESTAMPTZ,
    ADD COLUMN reset_from_conversation_id UUID,
    ADD CONSTRAINT conversations_channel_check CHECK (channel IN ('playground', 'web', 'whatsapp')),
    ADD CONSTRAINT conversations_lifecycle_check CHECK (lifecycle_status IN ('open', 'resolved', 'archived')),
    ADD CONSTRAINT conversations_handling_check CHECK (handling_mode IN ('bot_active', 'human_takeover')),
    ADD CONSTRAINT conversations_generation_check CHECK (generation_status IN ('accepted', 'retrieving', 'reranking', 'generating', 'completed', 'failed')),
    ADD CONSTRAINT conversations_locale_check CHECK (locale ~ '^[A-Za-z]{2}(-[A-Za-z]{2})?$'),
    ADD CONSTRAINT conversations_sequence_check CHECK (next_sequence > 0),
    ADD CONSTRAINT conversations_active_generation_check CHECK (
        (active_operation_id IS NULL AND active_generation_started_at IS NULL)
        OR (active_operation_id IS NOT NULL AND active_generation_started_at IS NOT NULL)
    );

ALTER TABLE conversations
    ADD CONSTRAINT conversations_tenant_customer_fkey FOREIGN KEY (tenant_id, customer_id)
        REFERENCES conversation_customers(tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT conversations_tenant_identity_fkey FOREIGN KEY (tenant_id, identity_id)
        REFERENCES conversation_identities(tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT conversations_tenant_creator_fkey FOREIGN KEY (tenant_id, created_by_user_id)
        REFERENCES users(tenant_id, id) ON DELETE SET NULL,
    ADD CONSTRAINT conversations_tenant_reset_from_fkey FOREIGN KEY (tenant_id, reset_from_conversation_id)
        REFERENCES conversations(tenant_id, id) ON DELETE SET NULL;

UPDATE conversations
SET lifecycle_status = CASE WHEN status = 'archived' THEN 'archived' ELSE 'open' END,
    handling_mode = CASE WHEN status = 'human_takeover' THEN 'human_takeover' ELSE 'bot_active' END,
    retention_expires_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP) + INTERVAL '90 days';

ALTER TABLE conversations ALTER COLUMN retention_expires_at SET NOT NULL;

ALTER TABLE messages
    ADD COLUMN sequence_number BIGINT,
    ADD COLUMN role VARCHAR(20),
    ADD COLUMN operation_id UUID,
    ADD COLUMN message_status VARCHAR(20) NOT NULL DEFAULT 'completed',
    ADD COLUMN response_state VARCHAR(30),
    ADD COLUMN product_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN fallback JSONB,
    ADD COLUMN usage_request_ledger_id UUID,
    ADD COLUMN encryption_version SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN provider VARCHAR(50),
    ADD COLUMN model VARCHAR(150),
    ADD COLUMN prompt_tokens INTEGER,
    ADD COLUMN completion_tokens INTEGER,
    ADD COLUMN total_tokens INTEGER,
    ADD COLUMN provider_cost_usd NUMERIC(20,12),
    ADD COLUMN cost_calculation_status VARCHAR(30),
    ADD COLUMN safe_diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN retention_expires_at TIMESTAMPTZ DEFAULT (CURRENT_TIMESTAMP + INTERVAL '90 days');

WITH ordered AS (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY tenant_id, conversation_id ORDER BY created_at, id) AS seq
    FROM messages
)
UPDATE messages m SET sequence_number = ordered.seq,
    role = CASE WHEN sender_type IN ('customer', 'user') THEN 'customer' WHEN sender_type = 'agent' THEN 'human' ELSE 'assistant' END,
    retention_expires_at = COALESCE(m.created_at, CURRENT_TIMESTAMP) + INTERVAL '90 days'
FROM ordered WHERE ordered.id = m.id;

UPDATE conversations c SET next_sequence = COALESCE((
    SELECT MAX(m.sequence_number) + 1 FROM messages m WHERE m.tenant_id = c.tenant_id AND m.conversation_id = c.id
), 1);

ALTER TABLE messages
    ALTER COLUMN sequence_number SET NOT NULL,
    ALTER COLUMN role SET NOT NULL,
    ALTER COLUMN retention_expires_at SET NOT NULL,
    ADD CONSTRAINT messages_role_check CHECK (role IN ('customer', 'assistant', 'human', 'system_event')),
    ADD CONSTRAINT messages_status_check CHECK (message_status IN ('accepted', 'completed', 'failed')),
    ADD CONSTRAINT messages_response_state_check CHECK (response_state IS NULL OR response_state IN ('supported', 'partially_supported', 'no_evidence', 'conflicting_evidence', 'unsafe_product_data', 'human_handoff')),
    ADD CONSTRAINT messages_sequence_check CHECK (sequence_number > 0),
    ADD CONSTRAINT messages_encryption_version_check CHECK (encryption_version IN (0, 1)),
    ADD CONSTRAINT messages_token_check CHECK (
        (prompt_tokens IS NULL AND completion_tokens IS NULL AND total_tokens IS NULL)
        OR (prompt_tokens >= 0 AND completion_tokens >= 0 AND total_tokens = prompt_tokens + completion_tokens)
    ),
    ADD CONSTRAINT messages_tenant_usage_fkey FOREIGN KEY (tenant_id, usage_request_ledger_id)
        REFERENCES usage_request_ledger(tenant_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX uq_messages_tenant_conversation_sequence
    ON messages(tenant_id, conversation_id, sequence_number);
CREATE UNIQUE INDEX uq_messages_tenant_id_id ON messages(tenant_id, id);
CREATE UNIQUE INDEX uq_messages_tenant_customer_operation
    ON messages(tenant_id, operation_id) WHERE operation_id IS NOT NULL AND role = 'customer';
CREATE INDEX idx_messages_tenant_conversation_page
    ON messages(tenant_id, conversation_id, sequence_number DESC);
CREATE INDEX idx_messages_retention ON messages(retention_expires_at);

CREATE TABLE message_citations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    message_id UUID NOT NULL,
    reference_id VARCHAR(30) NOT NULL,
    knowledge_item_id UUID NOT NULL,
    revision_id UUID NOT NULL,
    chunk_id VARCHAR(255) NOT NULL,
    label VARCHAR(300) NOT NULL,
    source_title VARCHAR(255) NOT NULL,
    page INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retention_expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT message_citations_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT message_citations_tenant_message_fkey FOREIGN KEY (tenant_id, message_id)
        REFERENCES messages(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT message_citations_tenant_item_fkey FOREIGN KEY (tenant_id, knowledge_item_id)
        REFERENCES knowledge_items(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT message_citations_tenant_revision_fkey FOREIGN KEY (tenant_id, revision_id)
        REFERENCES knowledge_item_versions(tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT message_citations_reference_unique UNIQUE (tenant_id, message_id, reference_id),
    CONSTRAINT message_citations_page_check CHECK (page IS NULL OR page > 0)
);

CREATE TABLE conversation_summaries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL,
    format_version VARCHAR(40) NOT NULL,
    covered_through_sequence BIGINT NOT NULL,
    summary_ciphertext TEXT NOT NULL,
    encryption_version SMALLINT NOT NULL DEFAULT 1,
    token_estimate INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retention_expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT conversation_summaries_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT conversation_summaries_tenant_conversation_fkey FOREIGN KEY (tenant_id, conversation_id)
        REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversation_summaries_sequence_unique UNIQUE (tenant_id, conversation_id, covered_through_sequence),
    CONSTRAINT conversation_summaries_bounds_check CHECK (covered_through_sequence > 0 AND token_estimate >= 0),
    CONSTRAINT conversation_summaries_encryption_check CHECK (encryption_version = 1)
);

CREATE TABLE conversation_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL,
    operation_id UUID,
    event_type VARCHAR(60) NOT NULL,
    from_state VARCHAR(30),
    to_state VARCHAR(30),
    actor_user_id UUID,
    safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retention_expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT conversation_events_tenant_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT conversation_events_tenant_conversation_fkey FOREIGN KEY (tenant_id, conversation_id)
        REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT conversation_events_tenant_actor_fkey FOREIGN KEY (tenant_id, actor_user_id)
        REFERENCES users(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_conversation_customers_retention ON conversation_customers(retention_expires_at);
CREATE INDEX idx_conversation_identities_retention ON conversation_identities(retention_expires_at);
CREATE INDEX idx_conversations_tenant_lifecycle_activity ON conversations(tenant_id, lifecycle_status, last_message_at DESC, created_at DESC);
CREATE INDEX idx_conversations_retention ON conversations(retention_expires_at, deletion_requested_at);
CREATE INDEX idx_message_citations_retention ON message_citations(retention_expires_at);
CREATE INDEX idx_conversation_summaries_latest ON conversation_summaries(tenant_id, conversation_id, covered_through_sequence DESC);
CREATE INDEX idx_conversation_summaries_retention ON conversation_summaries(retention_expires_at);
CREATE INDEX idx_conversation_events_timeline ON conversation_events(tenant_id, conversation_id, created_at DESC);
CREATE INDEX idx_conversation_events_retention ON conversation_events(retention_expires_at);

CREATE OR REPLACE FUNCTION reject_conversation_event_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('app.conversation_purge', true) = 'on' THEN RETURN OLD; END IF;
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'conversation events are append-only' USING ERRCODE = '55000';
END;
$$;
REVOKE ALL ON FUNCTION reject_conversation_event_mutation() FROM PUBLIC;
CREATE TRIGGER conversation_events_append_only BEFORE UPDATE OR DELETE ON conversation_events
FOR EACH ROW EXECUTE FUNCTION reject_conversation_event_mutation();

ALTER TABLE conversation_customers ENABLE ROW LEVEL SECURITY; ALTER TABLE conversation_customers FORCE ROW LEVEL SECURITY;
ALTER TABLE conversation_identities ENABLE ROW LEVEL SECURITY; ALTER TABLE conversation_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE message_citations ENABLE ROW LEVEL SECURITY; ALTER TABLE message_citations FORCE ROW LEVEL SECURITY;
ALTER TABLE conversation_summaries ENABLE ROW LEVEL SECURITY; ALTER TABLE conversation_summaries FORCE ROW LEVEL SECURITY;
ALTER TABLE conversation_events ENABLE ROW LEVEL SECURITY; ALTER TABLE conversation_events FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_conversation_customers ON conversation_customers FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_conversation_identities ON conversation_identities FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_message_citations ON message_citations FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_conversation_summaries ON conversation_summaries FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_conversation_events ON conversation_events FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- This worker primitive can only remove rows whose explicit deadline has passed or
-- whose deletion request has already been recorded. It returns identifiers solely
-- so rebuildable Redis keys can be cleared without exposing message content.
CREATE OR REPLACE FUNCTION purge_expired_conversations(p_limit INTEGER DEFAULT 100)
RETURNS TABLE(tenant_id UUID, conversation_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF p_limit < 1 OR p_limit > 500 THEN RAISE EXCEPTION 'invalid purge limit'; END IF;
    PERFORM set_config('app.conversation_purge', 'on', true);
    RETURN QUERY
    WITH due AS (
        SELECT c.id, c.tenant_id FROM public.conversations c
        WHERE c.retention_expires_at <= CURRENT_TIMESTAMP OR c.deletion_requested_at IS NOT NULL
        ORDER BY COALESCE(c.deletion_requested_at, c.retention_expires_at), c.id
        FOR UPDATE SKIP LOCKED LIMIT p_limit
    ), deleted AS (
        DELETE FROM public.conversations c USING due
        WHERE c.id = due.id AND c.tenant_id = due.tenant_id
        RETURNING c.tenant_id, c.id
    ) SELECT deleted.tenant_id, deleted.id FROM deleted;

    DELETE FROM public.conversation_customers cc
    WHERE NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.tenant_id = cc.tenant_id AND c.customer_id = cc.id);
END;
$$;
REVOKE ALL ON FUNCTION purge_expired_conversations(INTEGER) FROM PUBLIC;
