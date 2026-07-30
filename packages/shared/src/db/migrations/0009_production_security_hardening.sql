-- =================================================================
-- PRODUCTION SECURITY HARDENING
-- Platform lockout/password/session security, durable email retries,
-- and database-enforced append-only security records.
-- =================================================================

ALTER TABLE platform_admins
    ALTER COLUMN mfa_secret TYPE TEXT,
    ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP WITH TIME ZONE;

UPDATE platform_admins SET password_changed_at = COALESCE(password_changed_at, created_at);

ALTER TABLE platform_admin_invitations ALTER COLUMN mfa_secret TYPE TEXT;
ALTER TABLE platform_admin_mfa_resets ALTER COLUMN mfa_secret TYPE TEXT;

ALTER TABLE platform_refresh_tokens
    ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent TEXT,
    ADD COLUMN IF NOT EXISTS device_name VARCHAR(255);

CREATE TABLE IF NOT EXISTS platform_auth_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform_admin_id UUID NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
    purpose VARCHAR(30) NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT platform_auth_tokens_purpose_check CHECK (purpose IN ('password_reset'))
);
CREATE INDEX IF NOT EXISTS idx_platform_auth_tokens_active
    ON platform_auth_tokens (platform_admin_id, purpose, expires_at) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS platform_auth_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform_admin_id UUID REFERENCES platform_admins(id) ON DELETE RESTRICT,
    event_type VARCHAR(80) NOT NULL,
    success BOOLEAN NOT NULL,
    ip_address INET,
    user_agent TEXT,
    request_id VARCHAR(100),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_platform_auth_events_admin_created
    ON platform_auth_events (platform_admin_id, created_at DESC);

ALTER TABLE email_outbox
    ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 5;
ALTER TABLE platform_email_outbox
    ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 5;

CREATE INDEX IF NOT EXISTS idx_email_outbox_retry
    ON email_outbox (next_attempt_at, created_at)
    WHERE status <> 'sent' AND attempts < max_attempts;
CREATE INDEX IF NOT EXISTS idx_platform_email_outbox_retry
    ON platform_email_outbox (next_attempt_at, created_at)
    WHERE status <> 'sent' AND attempts < max_attempts;

CREATE OR REPLACE FUNCTION claim_tenant_email_outbox(p_limit INTEGER)
RETURNS TABLE (id UUID, tenant_id UUID, recipient VARCHAR(255), template VARCHAR(80), payload JSONB)
LANGUAGE SQL SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    WITH candidates AS (
        SELECT e.id FROM public.email_outbox e
        WHERE e.status <> 'sent' AND e.attempts < e.max_attempts
          AND e.next_attempt_at <= CURRENT_TIMESTAMP
          AND (e.locked_at IS NULL OR e.locked_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes')
        ORDER BY e.created_at ASC
        FOR UPDATE SKIP LOCKED LIMIT LEAST(GREATEST(p_limit, 1), 100)
    )
    UPDATE public.email_outbox e SET locked_at = CURRENT_TIMESTAMP
    FROM candidates c WHERE e.id = c.id
    RETURNING e.id, e.tenant_id, e.recipient, e.template::VARCHAR(80), e.payload;
$$;
REVOKE ALL ON FUNCTION claim_tenant_email_outbox(INTEGER) FROM PUBLIC;

CREATE OR REPLACE FUNCTION complete_tenant_email_outbox(
    p_id UUID, p_success BOOLEAN, p_provider_message_id TEXT, p_error TEXT
)
RETURNS VOID
LANGUAGE SQL SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    UPDATE public.email_outbox SET
        status = CASE WHEN p_success THEN 'sent' ELSE 'failed' END,
        provider_message_id = CASE WHEN p_success THEN p_provider_message_id ELSE provider_message_id END,
        attempts = attempts + 1,
        last_error = CASE WHEN p_success THEN NULL ELSE p_error END,
        sent_at = CASE WHEN p_success THEN CURRENT_TIMESTAMP ELSE sent_at END,
        next_attempt_at = CASE WHEN p_success THEN next_attempt_at ELSE CURRENT_TIMESTAMP + make_interval(secs => LEAST(3600, (POWER(2, LEAST(attempts, 6)) * 60)::INTEGER)) END,
        locked_at = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = p_id;
$$;
REVOKE ALL ON FUNCTION complete_tenant_email_outbox(UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION claim_platform_email_outbox(p_limit INTEGER)
RETURNS TABLE (id UUID, recipient VARCHAR(255), template VARCHAR(80), payload JSONB)
LANGUAGE SQL SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    WITH candidates AS (
        SELECT e.id FROM public.platform_email_outbox e
        WHERE e.status <> 'sent' AND e.attempts < e.max_attempts
          AND e.next_attempt_at <= CURRENT_TIMESTAMP
          AND (e.locked_at IS NULL OR e.locked_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes')
        ORDER BY e.created_at ASC
        FOR UPDATE SKIP LOCKED LIMIT LEAST(GREATEST(p_limit, 1), 100)
    )
    UPDATE public.platform_email_outbox e SET locked_at = CURRENT_TIMESTAMP
    FROM candidates c WHERE e.id = c.id
    RETURNING e.id, e.recipient, e.template::VARCHAR(80), e.payload;
$$;
REVOKE ALL ON FUNCTION claim_platform_email_outbox(INTEGER) FROM PUBLIC;

CREATE OR REPLACE FUNCTION complete_platform_email_outbox(
    p_id UUID, p_success BOOLEAN, p_provider_message_id TEXT, p_error TEXT
)
RETURNS VOID
LANGUAGE SQL SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    UPDATE public.platform_email_outbox SET
        status = CASE WHEN p_success THEN 'sent' ELSE 'failed' END,
        provider_message_id = CASE WHEN p_success THEN p_provider_message_id ELSE provider_message_id END,
        attempts = attempts + 1,
        last_error = CASE WHEN p_success THEN NULL ELSE p_error END,
        sent_at = CASE WHEN p_success THEN CURRENT_TIMESTAMP ELSE sent_at END,
        next_attempt_at = CASE WHEN p_success THEN next_attempt_at ELSE CURRENT_TIMESTAMP + make_interval(secs => LEAST(3600, (POWER(2, LEAST(attempts, 6)) * 60)::INTEGER)) END,
        locked_at = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = p_id;
$$;
REVOKE ALL ON FUNCTION complete_platform_email_outbox(UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION prevent_security_record_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $$
BEGIN
    IF current_setting('app.security_record_maintenance', true) = 'on'
       AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = CURRENT_USER AND rolsuper) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION '% records are append-only', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
CREATE TRIGGER audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_security_record_mutation();

DROP TRIGGER IF EXISTS auth_events_append_only ON auth_events;
CREATE TRIGGER auth_events_append_only
    BEFORE UPDATE OR DELETE ON auth_events
    FOR EACH ROW EXECUTE FUNCTION prevent_security_record_mutation();

DROP TRIGGER IF EXISTS platform_auth_events_append_only ON platform_auth_events;
CREATE TRIGGER platform_auth_events_append_only
    BEFORE UPDATE OR DELETE ON platform_auth_events
    FOR EACH ROW EXECUTE FUNCTION prevent_security_record_mutation();
