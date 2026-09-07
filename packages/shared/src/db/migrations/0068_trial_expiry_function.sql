CREATE OR REPLACE FUNCTION expire_tenant_trials(p_limit INTEGER DEFAULT 200)
RETURNS TABLE(subscription_id UUID, tenant_id UUID, plan_tier VARCHAR)
LANGUAGE SQL SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  WITH expired AS (
    SELECT id FROM tenant_subscriptions
    WHERE status='trialing' AND trial_ends_at <= CURRENT_TIMESTAMP
    ORDER BY trial_ends_at FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_limit,200),1),500)
  )
  UPDATE tenant_subscriptions s SET status='expired', updated_at=CURRENT_TIMESTAMP
  FROM expired e WHERE s.id=e.id
  RETURNING s.id, s.tenant_id, s.plan_tier;
$$;
REVOKE ALL ON FUNCTION expire_tenant_trials(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION expire_tenant_trials(INTEGER) TO ai_saas_app;
