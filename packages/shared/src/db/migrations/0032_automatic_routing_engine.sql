-- Module 5.4: durable routing cursor, reservation and bounded routing state.
CREATE TABLE routing_queue_cursors (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  queue_id UUID NOT NULL,
  cursor BIGINT NOT NULL DEFAULT 0 CHECK (cursor >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, queue_id),
  FOREIGN KEY (tenant_id, queue_id) REFERENCES conversation_queues(tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE routing_queue_cursors ENABLE ROW LEVEL SECURITY;
ALTER TABLE routing_queue_cursors FORCE ROW LEVEL SECURITY;
CREATE POLICY routing_queue_cursors_tenant_isolation ON routing_queue_cursors FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE conversation_assignments
  ADD COLUMN routing_strategy VARCHAR(20) NOT NULL DEFAULT 'manual',
  ADD COLUMN routing_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN reservation_units INTEGER NOT NULL DEFAULT 0 CHECK (reservation_units IN (0,1)),
  ADD CONSTRAINT conversation_assignments_routing_strategy_check CHECK (routing_strategy IN ('manual','least_loaded','round_robin')),
  ADD CONSTRAINT conversation_assignments_routing_metadata_check CHECK (jsonb_typeof(routing_metadata)='object');
ALTER TABLE handoff_requests
  ADD COLUMN reassignment_attempt INTEGER NOT NULL DEFAULT 0 CHECK (reassignment_attempt BETWEEN 0 AND 20),
  ADD COLUMN next_routing_at TIMESTAMPTZ,
  ADD COLUMN last_offered_agent_profile_id UUID,
  ADD CONSTRAINT handoff_requests_last_agent_fkey FOREIGN KEY (tenant_id,last_offered_agent_profile_id) REFERENCES agent_operational_profiles(tenant_id,id) ON DELETE SET NULL;
CREATE INDEX handoff_routing_queue_idx ON handoff_requests(tenant_id,queue_id,status,priority,deadline_at,requested_at,id);
CREATE INDEX assignment_offer_lease_idx ON conversation_assignments(tenant_id,status,lease_expires_at);

-- Operational events remain append-only and bounded by callers.
REVOKE ALL ON routing_queue_cursors FROM PUBLIC;
