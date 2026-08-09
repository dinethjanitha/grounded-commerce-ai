-- Module 5.6: bounded tenant inbox access paths. No new source-of-truth state.
CREATE INDEX conversations_inbox_state_idx
  ON conversations(tenant_id,lifecycle_status,takeover_state,priority,deadline_at,queue_entered_at,last_message_at DESC,id);
CREATE INDEX conversations_inbox_queue_idx
  ON conversations(tenant_id,queue_id,priority,deadline_at,last_message_at DESC,id)
  WHERE deletion_requested_at IS NULL;
CREATE INDEX conversations_inbox_snoozed_idx
  ON conversations(tenant_id,snoozed_until,id)
  WHERE snoozed_until IS NOT NULL;
CREATE INDEX assignments_inbox_agent_idx
  ON conversation_assignments(tenant_id,agent_profile_id,status,lease_expires_at,conversation_id);
CREATE INDEX handoffs_inbox_wait_idx
  ON handoff_requests(tenant_id,status,queue_id,requested_at,conversation_id);
CREATE INDEX conversation_tag_links_tag_idx
  ON conversation_tag_links(tenant_id,tag_id,conversation_id);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_user') THEN
    GRANT SELECT ON conversation_summaries,message_citations TO app_user;
  END IF;
END $$;
