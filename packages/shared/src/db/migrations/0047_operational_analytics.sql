-- Module 5.10: durable SLA, workload and cost analytics.
-- Episodes are keyed by handoff request; no transcript or ciphertext is stored.
CREATE TABLE operational_analytics_episodes (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  episode_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  handoff_request_id UUID NOT NULL,
  queue_id UUID,
  original_priority VARCHAR(16) NOT NULL,
  channel VARCHAR(20) NOT NULL,
  locale VARCHAR(10) NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL,
  queue_entered_at TIMESTAMPTZ,
  first_offer_at TIMESTAMPTZ,
  first_accepted_assignment_at TIMESTAMPTZ,
  first_human_response_at TIMESTAMPTZ,
  last_human_customer_activity_at TIMESTAMPTZ,
  terminal_at TIMESTAMPTZ,
  outcome VARCHAR(24) NOT NULL DEFAULT 'in_progress' CHECK (outcome IN ('in_progress','resolved','returned_to_ai','cancelled','abandoned','expired','archived')),
  assignment_count INTEGER NOT NULL DEFAULT 0 CHECK (assignment_count >= 0),
  reassignment_count INTEGER NOT NULL DEFAULT 0 CHECK (reassignment_count >= 0),
  transfer_count INTEGER NOT NULL DEFAULT 0 CHECK (transfer_count >= 0),
  takeover_count INTEGER NOT NULL DEFAULT 0 CHECK (takeover_count >= 0),
  offer_timeout_count INTEGER NOT NULL DEFAULT 0 CHECK (offer_timeout_count >= 0),
  decline_count INTEGER NOT NULL DEFAULT 0 CHECK (decline_count >= 0),
  claim_count INTEGER NOT NULL DEFAULT 0 CHECK (claim_count >= 0),
  supervisor_intervention_count INTEGER NOT NULL DEFAULT 0 CHECK (supervisor_intervention_count >= 0),
  return_to_ai_count INTEGER NOT NULL DEFAULT 0 CHECK (return_to_ai_count >= 0),
  reopen_count INTEGER NOT NULL DEFAULT 0 CHECK (reopen_count >= 0),
  target_seconds INTEGER,
  target_status VARCHAR(20) NOT NULL DEFAULT 'unavailable' CHECK (target_status IN ('configured','unavailable','not_applicable')),
  projection_version INTEGER NOT NULL DEFAULT 1,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, episode_id),
  UNIQUE (tenant_id, conversation_id, handoff_request_id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, handoff_request_id) REFERENCES handoff_requests(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE SET NULL,
  CHECK ((target_status='configured' AND target_seconds IS NOT NULL) OR (target_status<>'configured' AND target_seconds IS NULL))
);
CREATE INDEX operational_analytics_episode_range ON operational_analytics_episodes(tenant_id, requested_at, outcome);
CREATE INDEX operational_analytics_episode_queue ON operational_analytics_episodes(tenant_id, queue_id, requested_at);

ALTER TABLE handoff_requests ADD COLUMN IF NOT EXISTS sla_target_seconds_snapshot INTEGER;
ALTER TABLE handoff_requests ADD COLUMN IF NOT EXISTS sla_target_status_snapshot VARCHAR(20) NOT NULL DEFAULT 'unavailable';
ALTER TABLE handoff_requests ADD COLUMN IF NOT EXISTS original_queue_id UUID;
ALTER TABLE handoff_requests ADD COLUMN IF NOT EXISTS original_priority_snapshot VARCHAR(16);
ALTER TABLE handoff_requests ADD COLUMN IF NOT EXISTS queue_entered_at_snapshot TIMESTAMPTZ;
ALTER TABLE handoff_requests ADD CONSTRAINT handoff_sla_target_status_check CHECK (sla_target_status_snapshot IN ('configured','unavailable','not_applicable'));
UPDATE handoff_requests h SET sla_target_seconds_snapshot=q.sla_target_seconds,
  sla_target_status_snapshot=CASE WHEN q.sla_target_seconds IS NULL THEN 'unavailable' ELSE 'configured' END,
  original_queue_id=h.queue_id,original_priority_snapshot=h.priority,queue_entered_at_snapshot=COALESCE(h.queued_at,h.requested_at)
FROM conversation_queues q WHERE q.tenant_id=h.tenant_id AND q.id=h.queue_id;
ALTER TABLE handoff_requests ALTER COLUMN original_queue_id SET NOT NULL;
ALTER TABLE handoff_requests ALTER COLUMN original_priority_snapshot SET NOT NULL;
ALTER TABLE handoff_requests ADD CONSTRAINT handoff_original_queue_fkey FOREIGN KEY (tenant_id,original_queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE RESTRICT;
ALTER TABLE conversation_assignments ADD COLUMN IF NOT EXISTS capacity_snapshot INTEGER;
UPDATE conversation_assignments a SET capacity_snapshot=p.max_concurrent_conversations FROM agent_operational_profiles p WHERE p.tenant_id=a.tenant_id AND p.id=a.agent_profile_id;
ALTER TABLE conversation_assignments ALTER COLUMN capacity_snapshot SET NOT NULL;
ALTER TABLE conversation_assignments ADD CONSTRAINT assignment_capacity_snapshot_check CHECK (capacity_snapshot BETWEEN 1 AND 100);
CREATE OR REPLACE FUNCTION snapshot_assignment_capacity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN NEW.capacity_snapshot=OLD.capacity_snapshot;
  ELSE SELECT p.max_concurrent_conversations INTO NEW.capacity_snapshot FROM agent_operational_profiles p WHERE p.tenant_id=NEW.tenant_id AND p.id=NEW.agent_profile_id;
  END IF; RETURN NEW;
END $$;
CREATE TRIGGER assignment_capacity_snapshot BEFORE INSERT OR UPDATE ON conversation_assignments FOR EACH ROW EXECUTE FUNCTION snapshot_assignment_capacity();
CREATE OR REPLACE FUNCTION snapshot_handoff_sla_target() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    NEW.original_queue_id=OLD.original_queue_id; NEW.original_priority_snapshot=OLD.original_priority_snapshot;
    NEW.sla_target_seconds_snapshot=OLD.sla_target_seconds_snapshot; NEW.sla_target_status_snapshot=OLD.sla_target_status_snapshot;
    NEW.queue_entered_at_snapshot=COALESCE(OLD.queue_entered_at_snapshot,NEW.queued_at);
  ELSE
    NEW.original_queue_id=NEW.queue_id; NEW.original_priority_snapshot=NEW.priority;
    NEW.queue_entered_at_snapshot=NEW.queued_at;
    SELECT q.sla_target_seconds, CASE WHEN q.sla_target_seconds IS NULL THEN 'unavailable' ELSE 'configured' END
      INTO NEW.sla_target_seconds_snapshot, NEW.sla_target_status_snapshot
      FROM conversation_queues q WHERE q.tenant_id=NEW.tenant_id AND q.id=NEW.queue_id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS handoff_sla_snapshot ON handoff_requests;
CREATE TRIGGER handoff_sla_snapshot BEFORE INSERT OR UPDATE ON handoff_requests FOR EACH ROW EXECUTE FUNCTION snapshot_handoff_sla_target();

ALTER TABLE operational_analytics_episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_analytics_episodes FORCE ROW LEVEL SECURITY;
CREATE POLICY operational_analytics_episodes_tenant_isolation ON operational_analytics_episodes FOR ALL
  USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
REVOKE ALL ON operational_analytics_episodes FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON operational_analytics_episodes TO ai_saas_app;
END IF; END $$;
