-- Module 5 append-only histories remain immutable during normal application use,
-- while the established retention worker may cascade-delete an expired conversation.

CREATE OR REPLACE FUNCTION reject_operational_event_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' AND current_setting('app.conversation_purge',true)='on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'operational events are append-only' USING ERRCODE='55000';
END $$;

CREATE OR REPLACE FUNCTION reject_takeover_operation_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' AND current_setting('app.conversation_purge',true)='on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'takeover transition operations are immutable' USING ERRCODE='55000';
END $$;

CREATE OR REPLACE FUNCTION reject_human_message_operation_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' AND current_setting('app.conversation_purge',true)='on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'human message operations are immutable' USING ERRCODE='55000';
END $$;

CREATE OR REPLACE FUNCTION reject_supervisor_operation_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' AND current_setting('app.conversation_purge',true)='on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'supervisor operations are immutable' USING ERRCODE='55000';
END $$;

CREATE OR REPLACE FUNCTION guard_human_delivery_attempt_history()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF current_setting('app.conversation_purge',true)='on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'human delivery attempts are append-only';
  END IF;
  IF OLD.tenant_id<>NEW.tenant_id OR OLD.id<>NEW.id OR OLD.delivery_id<>NEW.delivery_id
     OR OLD.attempt_number<>NEW.attempt_number OR OLD.started_at<>NEW.started_at
     OR OLD.retention_expires_at<>NEW.retention_expires_at
     OR OLD.state<>'processing' OR NEW.state NOT IN ('delivered','retry_scheduled','permanently_failed')
     OR OLD.completed_at IS NOT NULL OR NEW.completed_at IS NULL THEN
    RAISE EXCEPTION 'human delivery attempt history is immutable';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION reject_operational_event_mutation(),reject_takeover_operation_mutation(),
  reject_human_message_operation_mutation(),reject_supervisor_operation_mutation(),
  guard_human_delivery_attempt_history() FROM PUBLIC;
