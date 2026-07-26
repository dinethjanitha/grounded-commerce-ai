-- =================================================================
-- TENANT RELATIONSHIP INTEGRITY
-- Prevents foreign keys from linking records across tenant boundaries.
-- =================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_tenant_id_id
    ON users (tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_tenant_id_id
    ON conversations (tenant_id, id);

ALTER TABLE conversations
    DROP CONSTRAINT IF EXISTS conversations_assigned_agent_id_fkey;

ALTER TABLE messages
    DROP CONSTRAINT IF EXISTS messages_conversation_id_fkey;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'conversations_tenant_assigned_agent_fkey'
    ) THEN
        ALTER TABLE conversations
            ADD CONSTRAINT conversations_tenant_assigned_agent_fkey
            FOREIGN KEY (tenant_id, assigned_agent_id)
            REFERENCES users (tenant_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'messages_tenant_conversation_fkey'
    ) THEN
        ALTER TABLE messages
            ADD CONSTRAINT messages_tenant_conversation_fkey
            FOREIGN KEY (tenant_id, conversation_id)
            REFERENCES conversations (tenant_id, id)
            ON DELETE CASCADE;
    END IF;
END $$;
