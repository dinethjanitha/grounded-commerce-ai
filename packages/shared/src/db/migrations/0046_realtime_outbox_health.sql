-- Sanitized aggregate realtime health for the application health endpoint.
CREATE OR REPLACE FUNCTION realtime_outbox_health()
RETURNS TABLE(pending_count BIGINT,terminal_failure_count BIGINT,oldest_pending_age_seconds INTEGER)
LANGUAGE SQL SECURITY DEFINER STABLE SET search_path=pg_catalog,public AS $$
  SELECT count(*) FILTER(WHERE published_at IS NULL AND terminal_failed_at IS NULL),
    count(*) FILTER(WHERE terminal_failed_at IS NOT NULL),
    COALESCE(EXTRACT(EPOCH FROM CURRENT_TIMESTAMP-min(occurred_at) FILTER(WHERE published_at IS NULL AND terminal_failed_at IS NULL))::integer,0)
  FROM realtime_outbox
$$;
REVOKE ALL ON FUNCTION realtime_outbox_health() FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT EXECUTE ON FUNCTION realtime_outbox_health() TO ai_saas_app; END IF; END $$;
