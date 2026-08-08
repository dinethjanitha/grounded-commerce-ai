ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS queue_id UUID,
  ADD COLUMN IF NOT EXISTS handoff_status VARCHAR(20) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS queue_entered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ;
ALTER TABLE agent_operational_profiles ADD CONSTRAINT agent_operational_profiles_tenant_id_unique UNIQUE (tenant_id,id);
ALTER TABLE conversations ADD CONSTRAINT conversations_priority_check CHECK (priority IN ('low','normal','high','urgent'));
ALTER TABLE conversations ADD CONSTRAINT conversations_handoff_status_check CHECK (handoff_status IN ('none','requested','queued','assigned','cancelled','expired','completed'));

CREATE TABLE conversation_queues (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL, description VARCHAR(500), is_active BOOLEAN NOT NULL DEFAULT TRUE,
  supported_channels TEXT[] NOT NULL DEFAULT ARRAY['web']::TEXT[], supported_languages TEXT[] NOT NULL DEFAULT ARRAY['en']::TEXT[],
  required_skills TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], preferred_skills TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  default_priority VARCHAR(16) NOT NULL DEFAULT 'normal', routing_strategy_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  acceptance_timeout_seconds INTEGER NOT NULL DEFAULT 120 CHECK (acceptance_timeout_seconds BETWEEN 10 AND 3600),
  sla_target_seconds INTEGER CHECK (sla_target_seconds IS NULL OR sla_target_seconds BETWEEN 60 AND 604800), business_hours_ref VARCHAR(120),
  created_by UUID, updated_by UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id,id), UNIQUE (tenant_id,name), FOREIGN KEY (tenant_id,created_by) REFERENCES users(tenant_id,id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id,updated_by) REFERENCES users(tenant_id,id) ON DELETE SET NULL,
  CHECK (default_priority IN ('low','normal','high','urgent')),
  CHECK (jsonb_typeof(routing_strategy_config)='object')
);
ALTER TABLE conversations ADD CONSTRAINT conversations_tenant_queue_fkey FOREIGN KEY (tenant_id,queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE SET NULL;

CREATE TABLE queue_agent_eligibility (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  queue_id UUID NOT NULL, agent_profile_id UUID NOT NULL, is_active BOOLEAN NOT NULL DEFAULT TRUE, priority_weight INTEGER NOT NULL DEFAULT 1 CHECK (priority_weight BETWEEN 1 AND 100),
  created_by UUID, updated_by UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id,id), UNIQUE (tenant_id,queue_id,agent_profile_id),
  FOREIGN KEY (tenant_id,queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,agent_profile_id) REFERENCES agent_operational_profiles(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,created_by) REFERENCES users(tenant_id,id) ON DELETE SET NULL, FOREIGN KEY (tenant_id,updated_by) REFERENCES users(tenant_id,id) ON DELETE SET NULL
);

CREATE TABLE handoff_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, conversation_id UUID NOT NULL, queue_id UUID NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','queued','assigned','cancelled','expired','completed')),
  reason_code VARCHAR(50) NOT NULL, reason_metadata JSONB NOT NULL DEFAULT '{}'::jsonb, priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  requested_by_type VARCHAR(20) NOT NULL CHECK (requested_by_type IN ('customer','tenant_user','system')), requested_by_id UUID, operation_id UUID NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, queued_at TIMESTAMPTZ, assigned_at TIMESTAMPTZ, cancelled_at TIMESTAMPTZ, expired_at TIMESTAMPTZ, deadline_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ NOT NULL, UNIQUE (tenant_id,id), UNIQUE (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE, FOREIGN KEY (tenant_id,queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,requested_by_id) REFERENCES users(tenant_id,id) ON DELETE SET NULL, CHECK (jsonb_typeof(reason_metadata)='object')
);
CREATE UNIQUE INDEX handoff_one_unresolved ON handoff_requests(tenant_id,conversation_id) WHERE status IN ('requested','queued','assigned');

CREATE TABLE conversation_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, conversation_id UUID NOT NULL, handoff_request_id UUID,
  queue_id UUID NOT NULL, agent_profile_id UUID NOT NULL, status VARCHAR(20) NOT NULL CHECK (status IN ('offered','accepted','declined','released','transferred','expired','cancelled')),
  operation_id UUID NOT NULL, lease_expires_at TIMESTAMPTZ, offered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, accepted_at TIMESTAMPTZ, declined_at TIMESTAMPTZ, released_at TIMESTAMPTZ, transferred_at TIMESTAMPTZ, expired_at TIMESTAMPTZ,
  release_reason VARCHAR(300), previous_assignment_id UUID, retention_expires_at TIMESTAMPTZ NOT NULL, UNIQUE (tenant_id,id), UNIQUE (tenant_id,operation_id),
  FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE, FOREIGN KEY (tenant_id,handoff_request_id) REFERENCES handoff_requests(tenant_id,id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id,queue_id) REFERENCES conversation_queues(tenant_id,id) ON DELETE RESTRICT, FOREIGN KEY (tenant_id,agent_profile_id) REFERENCES agent_operational_profiles(tenant_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id,previous_assignment_id) REFERENCES conversation_assignments(tenant_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX assignment_one_active ON conversation_assignments(tenant_id,conversation_id) WHERE status IN ('offered','accepted');
CREATE UNIQUE INDEX assignment_one_accepted ON conversation_assignments(tenant_id,conversation_id) WHERE status='accepted';
CREATE INDEX assignment_query_idx ON conversation_assignments(tenant_id,queue_id,status,lease_expires_at);

CREATE TABLE conversation_internal_notes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, conversation_id UUID NOT NULL, author_id UUID,
  ciphertext TEXT NOT NULL, encryption_version SMALLINT NOT NULL DEFAULT 1 CHECK (encryption_version=1), retention_expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id,id), FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE, FOREIGN KEY (tenant_id,author_id) REFERENCES users(tenant_id,id) ON DELETE SET NULL
);
CREATE TABLE conversation_tags (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name VARCHAR(60) NOT NULL, normalized_name VARCHAR(60) NOT NULL, color VARCHAR(20), created_by UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id,id), UNIQUE (tenant_id,normalized_name), FOREIGN KEY (tenant_id,created_by) REFERENCES users(tenant_id,id) ON DELETE SET NULL, CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$')
);
CREATE TABLE conversation_tag_links (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, conversation_id UUID NOT NULL, tag_id UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id,conversation_id,tag_id), FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE, FOREIGN KEY (tenant_id,tag_id) REFERENCES conversation_tags(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE conversation_operational_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, conversation_id UUID, event_type VARCHAR(60) NOT NULL, operation_id UUID, actor_id UUID, safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, retention_expires_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id,id), FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE, FOREIGN KEY (tenant_id,actor_id) REFERENCES users(tenant_id,id) ON DELETE SET NULL, CHECK (jsonb_typeof(safe_metadata)='object')
);
CREATE INDEX conversation_ops_idx ON conversation_operational_events(tenant_id,conversation_id,created_at DESC);

DO $$ DECLARE t TEXT; BEGIN FOR t IN SELECT unnest(ARRAY['conversation_queues','queue_agent_eligibility','handoff_requests','conversation_assignments','conversation_internal_notes','conversation_tags','conversation_tag_links','conversation_operational_events']) LOOP EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t); EXECUTE format('CREATE POLICY %I_tenant_isolation ON %I FOR ALL USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)',t,t); END LOOP; END $$;
CREATE OR REPLACE FUNCTION reject_operational_event_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'operational events are append-only' USING ERRCODE='55000'; END $$;
CREATE TRIGGER operational_events_append_only BEFORE UPDATE OR DELETE ON conversation_operational_events FOR EACH ROW EXECUTE FUNCTION reject_operational_event_mutation();
REVOKE ALL ON FUNCTION reject_operational_event_mutation() FROM PUBLIC;
