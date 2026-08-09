-- Preserve existing operational-history labels while mapping them into realtime-v1 names.
DROP TRIGGER realtime_operational_event ON conversation_operational_events;
CREATE OR REPLACE FUNCTION enqueue_realtime_operational_event()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE e UUID:=uuid_generate_v4(); et TEXT; entity_kind TEXT:='conversation'; entity UUID:=NEW.conversation_id;
  ver BIGINT:=0; reason TEXT:=NULLIF(UPPER(COALESCE(NEW.safe_metadata->>'reason_code','')),'');
  notify_title TEXT; notify_message TEXT; recipient RECORD;
BEGIN
  IF NEW.event_type='human_message_persisted' THEN RETURN NEW; END IF;
  et:=CASE NEW.event_type
    WHEN 'assignment_offered' THEN 'assignment_offered' WHEN 'assignment_accepted' THEN 'assignment_accepted'
    WHEN 'assignment_declined' THEN 'assignment_declined' WHEN 'conversation_claimed' THEN 'conversation_claimed'
    WHEN 'transfer' THEN 'conversation_transferred' WHEN 'snooze' THEN 'conversation_snoozed'
    WHEN 'resume' THEN 'conversation_resumed' WHEN 'resolve' THEN 'conversation_resolved'
    WHEN 'reopen' THEN 'conversation_reopened' WHEN 'return_to_ai' THEN 'returned_to_ai'
    WHEN 'supervisor_action' THEN CASE WHEN NEW.safe_metadata->>'action'='reassign' THEN 'conversation_reassigned' ELSE 'supervisor_action' END
    ELSE 'queue_changed' END;
  SELECT takeover_state_version INTO ver FROM conversations WHERE tenant_id=NEW.tenant_id AND id=NEW.conversation_id;
  IF NEW.safe_metadata ? 'assignment_id' THEN entity:=NULLIF(NEW.safe_metadata->>'assignment_id','')::uuid;entity_kind:='assignment'; END IF;
  INSERT INTO realtime_outbox(event_id,tenant_id,event_type,entity_type,entity_id,conversation_id,entity_version,reason_code,retention_expires_at)
  VALUES(e,NEW.tenant_id,et,entity_kind,entity,NEW.conversation_id,ver,reason,NEW.retention_expires_at);
  IF et IN ('assignment_offered','assignment_accepted','conversation_reassigned','conversation_transferred','supervisor_action','conversation_resolved','returned_to_ai') THEN
    notify_title:=CASE et WHEN 'assignment_offered' THEN 'New assignment offer' WHEN 'assignment_accepted' THEN 'Assignment accepted'
      WHEN 'conversation_reassigned' THEN 'Conversation reassigned' WHEN 'conversation_transferred' THEN 'Conversation transferred'
      WHEN 'conversation_resolved' THEN 'Conversation resolved' WHEN 'returned_to_ai' THEN 'Returned to AI' ELSE 'Supervisor action' END;
    notify_message:='Conversation state changed. Open the inbox to reconcile current state.';
    FOR recipient IN SELECT DISTINCT u.id FROM users u
      LEFT JOIN agent_operational_profiles p ON p.tenant_id=u.tenant_id AND p.user_id=u.id
      LEFT JOIN conversation_assignments a ON a.tenant_id=p.tenant_id AND a.agent_profile_id=p.id AND a.conversation_id=NEW.conversation_id AND a.status IN ('offered','accepted')
      WHERE u.tenant_id=NEW.tenant_id AND u.is_active AND (u.role IN ('owner','admin') OR a.id IS NOT NULL)
    LOOP
      INSERT INTO dashboard_notifications(tenant_id,recipient_user_id,event_id,kind,conversation_id,title,message,retention_expires_at)
      VALUES(NEW.tenant_id,recipient.id,e,et,NEW.conversation_id,notify_title,notify_message,NEW.retention_expires_at) ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER realtime_operational_event AFTER INSERT ON conversation_operational_events
FOR EACH ROW EXECUTE FUNCTION enqueue_realtime_operational_event();
