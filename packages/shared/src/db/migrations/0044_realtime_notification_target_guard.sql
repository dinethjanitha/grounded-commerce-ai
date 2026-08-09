-- Module 5.9 follow-up: customer-message notifications apply only to active human conversations.
CREATE OR REPLACE FUNCTION guard_dashboard_notification_target()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.kind='customer_message_persisted' AND NOT EXISTS(
    SELECT 1 FROM conversations c
    WHERE c.tenant_id=NEW.tenant_id AND c.id=NEW.conversation_id
      AND c.lifecycle_status='open' AND c.handling_mode='human_takeover'
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dashboard_notification_target_guard
BEFORE INSERT ON dashboard_notifications
FOR EACH ROW EXECUTE FUNCTION guard_dashboard_notification_target();
