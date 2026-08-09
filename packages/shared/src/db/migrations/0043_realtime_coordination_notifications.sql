-- Module 5.9: tenant realtime tickets, transactional outbox, and dashboard notifications.
CREATE TABLE realtime_tickets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ticket_hash CHAR(64) NOT NULL UNIQUE, user_id UUID NOT NULL, session_jti UUID NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('owner','admin','agent','viewer')),
  user_auth_version INTEGER NOT NULL, tenant_auth_version INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL, consumed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT realtime_tickets_user_fk FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX idx_realtime_tickets_expiry ON realtime_tickets(tenant_id,expires_at) WHERE consumed_at IS NULL;
ALTER TABLE realtime_tickets ENABLE ROW LEVEL SECURITY; ALTER TABLE realtime_tickets FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_realtime_tickets ON realtime_tickets FOR ALL USING(tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);

CREATE TABLE realtime_outbox (
  cursor BIGSERIAL PRIMARY KEY, event_id UUID NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_type VARCHAR(60) NOT NULL, entity_type VARCHAR(30) NOT NULL, entity_id UUID NOT NULL, conversation_id UUID,
  entity_version BIGINT NOT NULL DEFAULT 0, reason_code VARCHAR(60), status_code VARCHAR(60),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, available_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processing_started_at TIMESTAMPTZ, lease_owner UUID, attempt_count INTEGER NOT NULL DEFAULT 0,
  published_at TIMESTAMPTZ, terminal_failed_at TIMESTAMPTZ, safe_error_code VARCHAR(60), retention_expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT realtime_outbox_conversation_fk FOREIGN KEY(tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  CHECK(attempt_count BETWEEN 0 AND 10)
);
CREATE INDEX idx_realtime_outbox_claim ON realtime_outbox(available_at,cursor) WHERE published_at IS NULL AND terminal_failed_at IS NULL;
CREATE INDEX idx_realtime_outbox_tenant_cursor ON realtime_outbox(tenant_id,cursor);
ALTER TABLE realtime_outbox ENABLE ROW LEVEL SECURITY; ALTER TABLE realtime_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_realtime_outbox ON realtime_outbox FOR ALL USING(tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);

CREATE TABLE dashboard_notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL, event_id UUID NOT NULL, kind VARCHAR(60) NOT NULL, conversation_id UUID,
  title VARCHAR(120) NOT NULL, message VARCHAR(240) NOT NULL, read_at TIMESTAMPTZ, dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, retention_expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT dashboard_notifications_user_fk FOREIGN KEY(tenant_id,recipient_user_id) REFERENCES users(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT dashboard_notifications_conversation_fk FOREIGN KEY(tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT dashboard_notifications_dedupe UNIQUE(tenant_id,recipient_user_id,event_id)
);
CREATE INDEX idx_dashboard_notifications_recipient ON dashboard_notifications(tenant_id,recipient_user_id,created_at DESC) WHERE dismissed_at IS NULL;
ALTER TABLE dashboard_notifications ENABLE ROW LEVEL SECURITY; ALTER TABLE dashboard_notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_dashboard_notifications ON dashboard_notifications FOR ALL USING(tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);

CREATE OR REPLACE FUNCTION enqueue_realtime_event() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE e UUID:=uuid_generate_v4(); et TEXT; entity_kind TEXT:='conversation'; entity UUID; conv UUID; ver BIGINT:=0; reason TEXT; status TEXT; retained TIMESTAMPTZ; notify_title TEXT; notify_message TEXT; recipient RECORD;
BEGIN
 IF TG_TABLE_NAME='conversation_operational_events' THEN
  conv:=NEW.conversation_id; entity:=NEW.conversation_id; retained:=NEW.retention_expires_at; reason:=NULLIF(UPPER(COALESCE(NEW.safe_metadata->>'reason_code','')),'');
  et:=CASE NEW.event_type WHEN 'assignment_offered' THEN 'assignment_offered' WHEN 'assignment_accepted' THEN 'assignment_accepted' WHEN 'assignment_declined' THEN 'assignment_declined' WHEN 'conversation_claimed' THEN 'conversation_claimed' WHEN 'human_takeover_started' THEN 'takeover_started' WHEN 'conversation_transferred' THEN 'conversation_transferred' WHEN 'conversation_snoozed' THEN 'conversation_snoozed' WHEN 'conversation_resumed' THEN 'conversation_resumed' WHEN 'conversation_resolved' THEN 'conversation_resolved' WHEN 'conversation_reopened' THEN 'conversation_reopened' WHEN 'returned_to_ai' THEN 'returned_to_ai' WHEN 'supervisor_action' THEN 'supervisor_action' WHEN 'human_message_persisted' THEN 'human_message_persisted' ELSE 'queue_changed' END;
  SELECT takeover_state_version INTO ver FROM conversations WHERE tenant_id=NEW.tenant_id AND id=conv;
  entity:=COALESCE(NULLIF(NEW.safe_metadata->>'assignment_id','')::uuid,conv); entity_kind:=CASE WHEN NEW.safe_metadata ? 'assignment_id' THEN 'assignment' ELSE 'conversation' END;
 ELSIF TG_TABLE_NAME='messages' THEN
  IF NEW.role NOT IN ('customer','human') THEN RETURN NEW; END IF; conv:=NEW.conversation_id; entity:=NEW.id; entity_kind:='message'; et:=CASE NEW.role WHEN 'customer' THEN 'customer_message_persisted' ELSE 'human_message_persisted' END; ver:=NEW.sequence_number; retained:=NEW.retention_expires_at;
 ELSIF TG_TABLE_NAME='human_message_deliveries' THEN
  IF TG_OP='UPDATE' AND NEW.state=OLD.state THEN RETURN NEW; END IF; conv:=NEW.conversation_id; entity:=NEW.id; entity_kind:='delivery'; et:='delivery_state_changed'; ver:=NEW.attempt_count; status:=UPPER(NEW.state); reason:=NEW.safe_error_code; retained:=NEW.retention_expires_at;
 ELSIF TG_TABLE_NAME='agent_operational_profiles' THEN
  IF TG_OP='UPDATE' AND NEW.configured_presence=OLD.configured_presence AND NEW.heartbeat_at IS NOT DISTINCT FROM OLD.heartbeat_at AND NEW.active_conversations=OLD.active_conversations THEN RETURN NEW; END IF;
  entity:=NEW.id; entity_kind:='agent'; et:='presence_changed'; ver:=EXTRACT(EPOCH FROM NEW.updated_at)::bigint; status:=UPPER(NEW.configured_presence); retained:=CURRENT_TIMESTAMP+INTERVAL '7 days';
 ELSIF TG_TABLE_NAME='dashboard_notifications' THEN
  conv:=NEW.conversation_id; entity:=NEW.id; entity_kind:='notification'; et:='notification_created'; retained:=NEW.retention_expires_at;
 END IF;
 INSERT INTO realtime_outbox(event_id,tenant_id,event_type,entity_type,entity_id,conversation_id,entity_version,reason_code,status_code,retention_expires_at) VALUES(e,NEW.tenant_id,et,entity_kind,entity,conv,ver,reason,status,retained);
 IF et IN ('assignment_offered','assignment_accepted','conversation_reassigned','customer_message_persisted','human_message_persisted','conversation_transferred','supervisor_action','conversation_resolved','returned_to_ai') OR (et='delivery_state_changed' AND status='PERMANENTLY_FAILED') THEN
  notify_title:=CASE et WHEN 'assignment_offered' THEN 'New assignment offer' WHEN 'assignment_accepted' THEN 'Assignment accepted' WHEN 'customer_message_persisted' THEN 'New customer message' WHEN 'human_message_persisted' THEN 'New team reply' WHEN 'conversation_transferred' THEN 'Conversation transferred' WHEN 'conversation_resolved' THEN 'Conversation resolved' WHEN 'returned_to_ai' THEN 'Returned to AI' WHEN 'delivery_state_changed' THEN 'Delivery failed' ELSE 'Supervisor action' END;
  notify_message:=CASE et WHEN 'assignment_offered' THEN 'A conversation is ready for review.' WHEN 'customer_message_persisted' THEN 'An active conversation has a new customer message.' WHEN 'delivery_state_changed' THEN 'A human reply could not be delivered.' ELSE 'Conversation state changed. Open the inbox to reconcile current state.' END;
  FOR recipient IN SELECT DISTINCT u.id FROM users u LEFT JOIN agent_operational_profiles p ON p.tenant_id=u.tenant_id AND p.user_id=u.id LEFT JOIN conversation_assignments a ON a.tenant_id=p.tenant_id AND a.agent_profile_id=p.id AND a.conversation_id=conv AND a.status IN ('offered','accepted') WHERE u.tenant_id=NEW.tenant_id AND u.is_active AND (u.role IN ('owner','admin') OR a.id IS NOT NULL) LOOP
   INSERT INTO dashboard_notifications(tenant_id,recipient_user_id,event_id,kind,conversation_id,title,message,retention_expires_at) VALUES(NEW.tenant_id,recipient.id,e,et,conv,notify_title,notify_message,retained) ON CONFLICT DO NOTHING;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER realtime_operational_event AFTER INSERT ON conversation_operational_events FOR EACH ROW EXECUTE FUNCTION enqueue_realtime_event();
CREATE TRIGGER realtime_message_event AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION enqueue_realtime_event();
CREATE TRIGGER realtime_delivery_event AFTER INSERT OR UPDATE ON human_message_deliveries FOR EACH ROW EXECUTE FUNCTION enqueue_realtime_event();
CREATE TRIGGER realtime_presence_event AFTER INSERT OR UPDATE ON agent_operational_profiles FOR EACH ROW EXECUTE FUNCTION enqueue_realtime_event();
CREATE TRIGGER realtime_notification_event AFTER INSERT ON dashboard_notifications FOR EACH ROW EXECUTE FUNCTION enqueue_realtime_event();

CREATE OR REPLACE FUNCTION claim_realtime_outbox(p_owner UUID,p_limit INTEGER DEFAULT 100) RETURNS SETOF realtime_outbox LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN RETURN QUERY WITH due AS (SELECT cursor FROM realtime_outbox WHERE published_at IS NULL AND terminal_failed_at IS NULL AND available_at<=CURRENT_TIMESTAMP AND (processing_started_at IS NULL OR processing_started_at<CURRENT_TIMESTAMP-INTERVAL '60 seconds') ORDER BY cursor FOR UPDATE SKIP LOCKED LIMIT LEAST(GREATEST(p_limit,1),200)) UPDATE realtime_outbox o SET lease_owner=p_owner,processing_started_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1 FROM due WHERE o.cursor=due.cursor RETURNING o.*; END $$;
CREATE OR REPLACE FUNCTION consume_realtime_ticket(p_hash TEXT) RETURNS TABLE(tenant_id UUID,user_id UUID,session_jti UUID,role VARCHAR,user_auth_version INTEGER,tenant_auth_version INTEGER) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN RETURN QUERY UPDATE realtime_tickets rt SET consumed_at=CURRENT_TIMESTAMP FROM users u,tenants t,refresh_tokens s WHERE rt.ticket_hash=p_hash AND rt.consumed_at IS NULL AND rt.expires_at>CURRENT_TIMESTAMP AND u.tenant_id=rt.tenant_id AND u.id=rt.user_id AND u.is_active AND u.role=rt.role AND u.auth_version=rt.user_auth_version AND t.id=rt.tenant_id AND t.status='active' AND t.auth_version=rt.tenant_auth_version AND s.tenant_id=rt.tenant_id AND s.user_id=rt.user_id AND s.jti=rt.session_jti AND s.revoked_at IS NULL AND s.expires_at>CURRENT_TIMESTAMP RETURNING rt.tenant_id,rt.user_id,rt.session_jti,rt.role,rt.user_auth_version,rt.tenant_auth_version; END $$;
CREATE OR REPLACE FUNCTION complete_realtime_outbox(p_cursor BIGINT,p_owner UUID,p_success BOOLEAN,p_error TEXT DEFAULT NULL) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN UPDATE realtime_outbox SET published_at=CASE WHEN p_success THEN CURRENT_TIMESTAMP ELSE published_at END,processing_started_at=NULL,lease_owner=NULL,safe_error_code=CASE WHEN p_success THEN NULL ELSE LEFT(COALESCE(p_error,'REDIS_UNAVAILABLE'),60) END,terminal_failed_at=CASE WHEN NOT p_success AND attempt_count>=10 THEN CURRENT_TIMESTAMP ELSE terminal_failed_at END,available_at=CASE WHEN NOT p_success THEN CURRENT_TIMESTAMP+make_interval(secs=>LEAST(300,POWER(2,LEAST(attempt_count,8))::integer)) ELSE available_at END WHERE cursor=p_cursor AND lease_owner=p_owner; END $$;
CREATE OR REPLACE FUNCTION purge_realtime_history(p_limit INTEGER DEFAULT 500) RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ DECLARE n INTEGER; BEGIN WITH gone AS (SELECT cursor FROM realtime_outbox WHERE retention_expires_at<CURRENT_TIMESTAMP AND (published_at IS NOT NULL OR terminal_failed_at IS NOT NULL) LIMIT LEAST(GREATEST(p_limit,1),2000)) DELETE FROM realtime_outbox USING gone WHERE realtime_outbox.cursor=gone.cursor; GET DIAGNOSTICS n=ROW_COUNT; DELETE FROM realtime_tickets WHERE expires_at<CURRENT_TIMESTAMP; RETURN n; END $$;
REVOKE ALL ON FUNCTION claim_realtime_outbox(UUID,INTEGER),consume_realtime_ticket(TEXT),complete_realtime_outbox(BIGINT,UUID,BOOLEAN,TEXT),purge_realtime_history(INTEGER) FROM PUBLIC;
REVOKE ALL ON realtime_tickets,realtime_outbox,dashboard_notifications FROM PUBLIC;

DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT SELECT,INSERT,UPDATE ON realtime_tickets,dashboard_notifications TO ai_saas_app; GRANT SELECT,INSERT ON realtime_outbox TO ai_saas_app; GRANT USAGE,SELECT ON SEQUENCE realtime_outbox_cursor_seq TO ai_saas_app; GRANT EXECUTE ON FUNCTION claim_realtime_outbox(UUID,INTEGER),consume_realtime_ticket(TEXT),complete_realtime_outbox(BIGINT,UUID,BOOLEAN,TEXT),purge_realtime_history(INTEGER) TO ai_saas_app; END IF; END $$;
