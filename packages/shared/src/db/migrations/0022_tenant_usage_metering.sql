-- =================================================================
-- MODULE 4.5 TENANT USAGE, QUOTA, BUDGET, AND PROVIDER COST METERING
-- Durable logical request reservations plus append-only attempt history.
-- No prompt, query, evidence, answer, vector, or provider body is stored.
-- =================================================================

CREATE TABLE usage_request_ledger (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    operation_id UUID NOT NULL,
    correlation_request_id VARCHAR(100),
    operation_type VARCHAR(50) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'reserved',
    quota_month DATE NOT NULL,
    quota_consumed BOOLEAN NOT NULL DEFAULT TRUE,
    budget_reservation_usd NUMERIC(20, 12) NOT NULL DEFAULT 0,
    error_code VARCHAR(80),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT usage_request_ledger_status_check
        CHECK (status IN ('reserved', 'completed', 'failed')),
    CONSTRAINT usage_request_ledger_budget_check CHECK (budget_reservation_usd >= 0),
    CONSTRAINT usage_request_ledger_tenant_operation_unique UNIQUE (tenant_id, operation_id),
    CONSTRAINT usage_request_ledger_tenant_id_unique UNIQUE (tenant_id, id)
);

CREATE INDEX idx_usage_request_ledger_tenant_month
    ON usage_request_ledger (tenant_id, quota_month, quota_consumed, created_at DESC);
CREATE INDEX idx_usage_request_ledger_active_budget
    ON usage_request_ledger (tenant_id, quota_month, budget_reservation_usd)
    WHERE status = 'reserved' AND budget_reservation_usd > 0;

ALTER TABLE usage_logs RENAME COLUMN model_name TO model;
ALTER TABLE usage_logs RENAME COLUMN estimated_cost_usd TO provider_cost_usd;
ALTER TABLE usage_logs
    ALTER COLUMN model DROP NOT NULL,
    ALTER COLUMN prompt_tokens DROP NOT NULL,
    ALTER COLUMN prompt_tokens DROP DEFAULT,
    ALTER COLUMN completion_tokens DROP NOT NULL,
    ALTER COLUMN completion_tokens DROP DEFAULT,
    ALTER COLUMN total_tokens DROP NOT NULL,
    ALTER COLUMN total_tokens DROP DEFAULT,
    ALTER COLUMN provider_cost_usd TYPE NUMERIC(20, 12),
    ALTER COLUMN provider_cost_usd DROP NOT NULL,
    ALTER COLUMN provider_cost_usd DROP DEFAULT,
    ADD COLUMN request_ledger_id UUID,
    ADD COLUMN attempt_number INTEGER,
    ADD COLUMN provider VARCHAR(50) NOT NULL DEFAULT 'unknown',
    ADD COLUMN provider_request_id VARCHAR(255),
    ADD COLUMN route VARCHAR(30),
    ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT 'completed',
    ADD COLUMN failure_code VARCHAR(80),
    ADD COLUMN fallback_model_used BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN latency_ms INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN cost_calculation_status VARCHAR(30) NOT NULL DEFAULT 'unavailable',
    ADD COLUMN pricing_version VARCHAR(100),
    ADD COLUMN pricing_currency CHAR(3),
    ADD COLUMN pricing_effective_date DATE,
    ADD COLUMN input_rate_per_million NUMERIC(20, 12),
    ADD COLUMN output_rate_per_million NUMERIC(20, 12);

-- The original default represented unknown cost as zero. Preserve the history but
-- correct its semantics before installing the new constraints.
UPDATE usage_logs
SET provider_cost_usd = NULL,
    cost_calculation_status = 'unavailable',
    provider = 'unknown'
WHERE request_ledger_id IS NULL;

ALTER TABLE usage_logs
    ADD CONSTRAINT usage_logs_tenant_id_unique UNIQUE (tenant_id, id),
    ADD CONSTRAINT usage_logs_tenant_ledger_fkey
        FOREIGN KEY (tenant_id, request_ledger_id)
        REFERENCES usage_request_ledger(tenant_id, id) ON DELETE RESTRICT,
    ADD CONSTRAINT usage_logs_attempt_check CHECK (attempt_number IS NULL OR attempt_number > 0),
    ADD CONSTRAINT usage_logs_token_check CHECK (
        (prompt_tokens IS NULL AND completion_tokens IS NULL AND total_tokens IS NULL)
        OR (prompt_tokens >= 0 AND completion_tokens >= 0 AND total_tokens = prompt_tokens + completion_tokens)
    ),
    ADD CONSTRAINT usage_logs_cost_status_check
        CHECK (cost_calculation_status IN ('actual', 'estimated', 'unavailable', 'not_applicable')),
    ADD CONSTRAINT usage_logs_cost_semantics_check CHECK (
        (cost_calculation_status IN ('actual', 'estimated') AND provider_cost_usd IS NOT NULL AND provider_cost_usd >= 0 AND pricing_currency = 'USD')
        OR (cost_calculation_status = 'not_applicable' AND provider_cost_usd = 0 AND pricing_currency = 'USD')
        OR (cost_calculation_status = 'unavailable' AND provider_cost_usd IS NULL)
    ),
    ADD CONSTRAINT usage_logs_pricing_snapshot_check CHECK (
        cost_calculation_status NOT IN ('estimated')
        OR (pricing_version IS NOT NULL AND pricing_effective_date IS NOT NULL
            AND input_rate_per_million IS NOT NULL AND output_rate_per_million IS NOT NULL)
    ),
    ADD CONSTRAINT usage_logs_latency_check CHECK (latency_ms >= 0),
    ADD CONSTRAINT usage_logs_status_check CHECK (
        status IN ('completed', 'skipped', 'fallback', 'invalid_output', 'provider_error')
    );

CREATE UNIQUE INDEX uq_usage_logs_ledger_attempt
    ON usage_logs (tenant_id, request_ledger_id, attempt_number)
    WHERE request_ledger_id IS NOT NULL;
CREATE UNIQUE INDEX uq_usage_logs_provider_request
    ON usage_logs (tenant_id, provider, provider_request_id)
    WHERE provider_request_id IS NOT NULL;
CREATE INDEX idx_usage_logs_tenant_operation_date
    ON usage_logs (tenant_id, operation_type, created_at DESC);
CREATE INDEX idx_usage_logs_tenant_provider_model_date
    ON usage_logs (tenant_id, provider, model, created_at DESC);

CREATE OR REPLACE FUNCTION reject_usage_log_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'usage history is append-only' USING ERRCODE = '55000';
END;
$$;
REVOKE ALL ON FUNCTION reject_usage_log_mutation() FROM PUBLIC;

CREATE TRIGGER usage_logs_append_only
BEFORE UPDATE OR DELETE ON usage_logs
FOR EACH ROW EXECUTE FUNCTION reject_usage_log_mutation();

ALTER TABLE usage_request_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_request_ledger FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_usage_request_ledger ON usage_request_ledger;
CREATE POLICY tenant_isolation_usage_request_ledger ON usage_request_ledger
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_usage_logs ON usage_logs;
CREATE POLICY tenant_isolation_usage_logs ON usage_logs
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Platform financial reporting is deliberately limited to superadmins/admins.
-- Support staff cannot execute this function, even with a tenant filter.
CREATE OR REPLACE FUNCTION platform_usage_breakdown(
    p_from TIMESTAMP WITH TIME ZONE,
    p_to TIMESTAMP WITH TIME ZONE,
    p_tenant_id UUID DEFAULT NULL
)
RETURNS TABLE (
    tenant_id UUID, tenant_name VARCHAR(255), usage_day DATE,
    operation_type VARCHAR(50), provider VARCHAR(50), model VARCHAR(100), status VARCHAR(30),
    request_count BIGINT, failure_count BIGINT, fallback_count BIGINT,
    prompt_tokens BIGINT, completion_tokens BIGINT, total_tokens BIGINT,
    provider_cost_usd NUMERIC, average_latency_ms NUMERIC
)
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = pg_catalog, public AS $$
BEGIN
    IF NOT public.platform_admin_has_role(ARRAY['superadmin', 'admin']::TEXT[]) THEN
        RAISE EXCEPTION 'platform financial access denied' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT l.tenant_id, t.name, (l.created_at AT TIME ZONE 'UTC')::DATE,
        l.operation_type, l.provider, l.model, l.status,
        COUNT(DISTINCT l.request_ledger_id),
        COUNT(DISTINCT l.request_ledger_id) FILTER (WHERE l.status IN ('provider_error', 'invalid_output')),
        COUNT(DISTINCT l.request_ledger_id) FILTER (WHERE l.fallback_model_used OR l.status = 'fallback'),
        COALESCE(SUM(l.prompt_tokens), 0)::BIGINT,
        COALESCE(SUM(l.completion_tokens), 0)::BIGINT,
        COALESCE(SUM(l.total_tokens), 0)::BIGINT,
        COALESCE(SUM(l.provider_cost_usd), 0),
        COALESCE(AVG(l.latency_ms), 0)
    FROM public.usage_logs l
    JOIN public.tenants t ON t.id = l.tenant_id
    WHERE l.created_at >= p_from AND l.created_at < p_to
      AND (p_tenant_id IS NULL OR l.tenant_id = p_tenant_id)
    GROUP BY l.tenant_id, t.name, (l.created_at AT TIME ZONE 'UTC')::DATE,
        l.operation_type, l.provider, l.model, l.status
    ORDER BY usage_day, tenant_name, provider, model;
END;
$$;
REVOKE ALL ON FUNCTION platform_usage_breakdown(TIMESTAMPTZ, TIMESTAMPTZ, UUID) FROM PUBLIC;
