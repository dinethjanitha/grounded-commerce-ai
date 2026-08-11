-- Module 5.11: bounded lifecycle claims and terminal delivery-attempt immutability.
CREATE INDEX human_delivery_global_due_idx
  ON human_message_deliveries(next_attempt_at,id)
  WHERE state IN ('pending','retry_scheduled','processing');

CREATE OR REPLACE FUNCTION claim_module5_reconciliation_tenants(p_limit INTEGER DEFAULT 25)
RETURNS TABLE(tenant_id UUID)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT t.id
  FROM public.tenants t
  WHERE t.status='active' AND (
    EXISTS (
      SELECT 1 FROM public.conversation_assignments a
      JOIN public.agent_operational_profiles p ON p.tenant_id=a.tenant_id AND p.id=a.agent_profile_id
      JOIN public.users u ON u.tenant_id=p.tenant_id AND u.id=p.user_id
      WHERE a.tenant_id=t.id AND a.status IN ('offered','accepted') AND (
        NOT u.is_active OR u.role<>'agent' OR NOT p.assignment_enabled
        OR p.configured_presence IN ('away','offline')
        OR p.heartbeat_at IS NULL OR p.heartbeat_at<CURRENT_TIMESTAMP-INTERVAL '90 seconds'
      )
    ) OR EXISTS (
      SELECT 1 FROM public.agent_operational_profiles p
      WHERE p.tenant_id=t.id AND p.active_conversations<>(
        SELECT COUNT(*)::integer FROM public.conversation_assignments a
        WHERE a.tenant_id=p.tenant_id AND a.agent_profile_id=p.id
          AND a.status IN ('offered','accepted') AND a.reservation_units=1
      )
    ) OR EXISTS (
      SELECT 1 FROM public.conversation_transfer_intents i
      WHERE i.tenant_id=t.id AND i.status='pending' AND i.expires_at<=CURRENT_TIMESTAMP
    )
  )
  ORDER BY t.id
  LIMIT LEAST(GREATEST(p_limit,1),100)
$$;

CREATE OR REPLACE FUNCTION claim_human_delivery_tenants(p_limit INTEGER DEFAULT 25)
RETURNS TABLE(tenant_id UUID)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT DISTINCT d.tenant_id
  FROM public.human_message_deliveries d
  JOIN public.tenants t ON t.id=d.tenant_id AND t.status='active'
  WHERE d.attempt_count<5 AND (
    (d.state IN ('pending','retry_scheduled') AND COALESCE(d.next_attempt_at,CURRENT_TIMESTAMP)<=CURRENT_TIMESTAMP)
    OR (d.state='processing' AND d.processing_started_at<CURRENT_TIMESTAMP-INTERVAL '5 minutes')
  )
  ORDER BY d.tenant_id
  LIMIT LEAST(GREATEST(p_limit,1),100)
$$;

CREATE OR REPLACE FUNCTION guard_human_delivery_attempt_history()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'human delivery attempts are append-only'; END IF;
  IF OLD.tenant_id<>NEW.tenant_id OR OLD.id<>NEW.id OR OLD.delivery_id<>NEW.delivery_id
     OR OLD.attempt_number<>NEW.attempt_number OR OLD.started_at<>NEW.started_at
     OR OLD.retention_expires_at<>NEW.retention_expires_at
     OR OLD.state<>'processing' OR NEW.state NOT IN ('delivered','retry_scheduled','permanently_failed')
     OR OLD.completed_at IS NOT NULL OR NEW.completed_at IS NULL THEN
    RAISE EXCEPTION 'human delivery attempt history is immutable';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS human_delivery_attempt_history_guard ON human_message_delivery_attempts;
CREATE TRIGGER human_delivery_attempt_history_guard
BEFORE UPDATE OR DELETE ON human_message_delivery_attempts
FOR EACH ROW EXECUTE FUNCTION guard_human_delivery_attempt_history();

REVOKE ALL ON FUNCTION claim_module5_reconciliation_tenants(INTEGER),claim_human_delivery_tenants(INTEGER),guard_human_delivery_attempt_history() FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
  GRANT EXECUTE ON FUNCTION claim_module5_reconciliation_tenants(INTEGER),claim_human_delivery_tenants(INTEGER) TO ai_saas_app;
END IF; END $$;
