ALTER TABLE users ADD CONSTRAINT users_tenant_id_unique UNIQUE (tenant_id, id);
CREATE TABLE IF NOT EXISTS agent_operational_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  configured_presence VARCHAR(16) NOT NULL DEFAULT 'offline' CHECK (configured_presence IN ('available','busy','away','offline')),
  presence_reason VARCHAR(500),
  assignment_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  supported_languages TEXT[] NOT NULL DEFAULT ARRAY['en']::TEXT[],
  supported_channels TEXT[] NOT NULL DEFAULT ARRAY['web']::TEXT[],
  skills TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  departments TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  working_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  timezone VARCHAR(80) NOT NULL DEFAULT 'UTC',
  max_concurrent_conversations INTEGER NOT NULL DEFAULT 5 CHECK (max_concurrent_conversations BETWEEN 1 AND 100),
  active_conversations INTEGER NOT NULL DEFAULT 0 CHECK (active_conversations >= 0),
  heartbeat_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT agent_operational_profiles_tenant_user_unique UNIQUE (tenant_id, user_id),
  CONSTRAINT agent_operational_profiles_tenant_user_fkey FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS agent_operational_profiles_tenant_presence_idx ON agent_operational_profiles(tenant_id, configured_presence, updated_at);
ALTER TABLE agent_operational_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_operational_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agent_operational_profiles_tenant_isolation ON agent_operational_profiles;
CREATE POLICY agent_operational_profiles_tenant_isolation ON agent_operational_profiles FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
