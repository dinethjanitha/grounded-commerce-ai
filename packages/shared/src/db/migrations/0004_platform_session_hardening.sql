-- =================================================================
-- PLATFORM SESSION HARDENING
-- Single-use MFA challenges and platform refresh-token reuse tracking.
-- =================================================================

CREATE TABLE IF NOT EXISTS platform_mfa_challenges (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform_admin_id UUID NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
    jti UUID UNIQUE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_platform_mfa_challenges_admin_active
    ON platform_mfa_challenges (platform_admin_id, expires_at)
    WHERE used_at IS NULL;

ALTER TABLE platform_refresh_tokens
    ADD COLUMN IF NOT EXISTS replaced_by_jti UUID;
