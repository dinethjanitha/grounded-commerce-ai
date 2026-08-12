-- Module 6.5: consent-aware widget lead capture. Contact content is encrypted
-- by the application; lifecycle rows deliberately contain no customer content.

CREATE TABLE widget_lead_config_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  installation_id UUID NOT NULL,
  version INTEGER NOT NULL,
  enabled BOOLEAN NOT NULL,
  name_enabled BOOLEAN NOT NULL,
  name_required BOOLEAN NOT NULL,
  email_enabled BOOLEAN NOT NULL,
  email_required BOOLEAN NOT NULL,
  phone_enabled BOOLEAN NOT NULL,
  phone_required BOOLEAN NOT NULL,
  disclosure_text VARCHAR(500) NOT NULL,
  purpose_text VARCHAR(300) NOT NULL,
  privacy_policy_url VARCHAR(500),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT widget_lead_configs_tenant_id_unique UNIQUE (tenant_id,id),
  CONSTRAINT widget_lead_configs_version_unique UNIQUE (tenant_id,installation_id,version),
  CONSTRAINT widget_lead_configs_installation_fk FOREIGN KEY (tenant_id,installation_id) REFERENCES widget_installations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_lead_configs_creator_fk FOREIGN KEY (tenant_id,created_by) REFERENCES users(tenant_id,id),
  CONSTRAINT widget_lead_configs_fields_check CHECK (
    (NOT enabled) OR name_enabled OR email_enabled OR phone_enabled
  ),
  CONSTRAINT widget_lead_configs_required_check CHECK (
    (NOT name_required OR name_enabled) AND (NOT email_required OR email_enabled) AND (NOT phone_required OR phone_enabled)
  ),
  CONSTRAINT widget_lead_configs_text_check CHECK (
    length(btrim(disclosure_text)) BETWEEN 1 AND 500 AND length(btrim(purpose_text)) BETWEEN 1 AND 300
  ),
  CONSTRAINT widget_lead_configs_url_check CHECK (privacy_policy_url IS NULL OR privacy_policy_url ~ '^https://[^[:space:]]+$')
);

ALTER TABLE widget_installations ADD COLUMN current_lead_config_id UUID;
ALTER TABLE widget_installations ADD CONSTRAINT widget_installations_lead_config_fk
  FOREIGN KEY (tenant_id,current_lead_config_id) REFERENCES widget_lead_config_versions(tenant_id,id);

CREATE TABLE widget_lead_captures (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  installation_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  conversation_id UUID,
  anonymous_session_id UUID NOT NULL,
  config_version_id UUID NOT NULL,
  name_ciphertext TEXT,
  email_ciphertext TEXT,
  phone_ciphertext TEXT,
  email_lookup_hash CHAR(64),
  phone_lookup_hash CHAR(64),
  encryption_version SMALLINT NOT NULL DEFAULT 1,
  consented_at TIMESTAMPTZ NOT NULL,
  normalized_origin TEXT NOT NULL,
  action VARCHAR(30) NOT NULL,
  marketing_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  withdrawn_at TIMESTAMPTZ,
  deletion_requested_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT widget_leads_tenant_id_unique UNIQUE (tenant_id,id),
  CONSTRAINT widget_leads_customer_unique UNIQUE (tenant_id,installation_id,customer_id),
  CONSTRAINT widget_leads_installation_fk FOREIGN KEY (tenant_id,installation_id) REFERENCES widget_installations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_leads_customer_fk FOREIGN KEY (tenant_id,customer_id) REFERENCES conversation_customers(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_leads_conversation_fk FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_leads_session_fk FOREIGN KEY (tenant_id,anonymous_session_id) REFERENCES widget_anonymous_sessions(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_leads_config_fk FOREIGN KEY (tenant_id,config_version_id) REFERENCES widget_lead_config_versions(tenant_id,id) ON DELETE RESTRICT,
  CONSTRAINT widget_leads_encryption_check CHECK (encryption_version=1),
  CONSTRAINT widget_leads_action_check CHECK (action IN ('granted','corrected','withdrawn','deletion_requested')),
  CONSTRAINT widget_leads_contact_check CHECK (name_ciphertext IS NOT NULL OR email_ciphertext IS NOT NULL OR phone_ciphertext IS NOT NULL),
  CONSTRAINT widget_leads_hash_check CHECK ((email_lookup_hash IS NULL OR email_lookup_hash ~ '^[0-9a-f]{64}$') AND (phone_lookup_hash IS NULL OR phone_lookup_hash ~ '^[0-9a-f]{64}$'))
);
CREATE INDEX widget_leads_retention_idx ON widget_lead_captures(tenant_id,retention_expires_at);
CREATE INDEX widget_leads_email_idx ON widget_lead_captures(tenant_id,email_lookup_hash) WHERE email_lookup_hash IS NOT NULL;
CREATE INDEX widget_leads_phone_idx ON widget_lead_captures(tenant_id,phone_lookup_hash) WHERE phone_lookup_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION purge_expired_widget_leads(p_limit INTEGER DEFAULT 100)
RETURNS TABLE(tenant_id UUID, capture_id UUID) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM set_config('app.conversation_purge','on',true);
  RETURN QUERY WITH gone AS (
    SELECT l.tenant_id,l.id FROM widget_lead_captures l
    WHERE l.retention_expires_at<=CURRENT_TIMESTAMP OR l.deletion_requested_at IS NOT NULL
    ORDER BY l.retention_expires_at,l.id LIMIT LEAST(GREATEST(p_limit,1),500)
  ), deleted AS (
    DELETE FROM widget_lead_captures l USING gone g WHERE l.tenant_id=g.tenant_id AND l.id=g.id RETURNING l.tenant_id,l.id
  ) SELECT deleted.tenant_id,deleted.id FROM deleted;
END $$;

CREATE TABLE widget_lead_operations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  capture_id UUID NOT NULL, operation_id UUID NOT NULL, action VARCHAR(30) NOT NULL,
  request_fingerprint CHAR(64) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retention_expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT widget_lead_operations_unique UNIQUE (tenant_id,operation_id),
  CONSTRAINT widget_lead_operations_capture_fk FOREIGN KEY (tenant_id,capture_id) REFERENCES widget_lead_captures(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_lead_operations_action_check CHECK (action IN ('granted','corrected','withdrawn','deletion_requested'))
);

CREATE TABLE widget_lead_lifecycle_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  capture_id UUID NOT NULL, installation_id UUID NOT NULL, customer_id UUID NOT NULL,
  conversation_id UUID, event_type VARCHAR(30) NOT NULL, operation_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, retention_expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT widget_lead_events_tenant_id_unique UNIQUE (tenant_id,id),
  CONSTRAINT widget_lead_events_capture_fk FOREIGN KEY (tenant_id,capture_id) REFERENCES widget_lead_captures(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_lead_events_installation_fk FOREIGN KEY (tenant_id,installation_id) REFERENCES widget_installations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_lead_events_customer_fk FOREIGN KEY (tenant_id,customer_id) REFERENCES conversation_customers(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_lead_events_conversation_fk FOREIGN KEY (tenant_id,conversation_id) REFERENCES conversations(tenant_id,id) ON DELETE CASCADE,
  CONSTRAINT widget_lead_events_type_check CHECK (event_type IN ('granted','corrected','withdrawn','deletion_requested'))
);

CREATE OR REPLACE FUNCTION reject_widget_lead_history_mutation() RETURNS TRIGGER LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' AND current_setting('app.conversation_purge',true)='on' THEN RETURN OLD; END IF;
  IF pg_trigger_depth()>1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'widget lead history is append-only' USING ERRCODE='55000';
END $$;
CREATE TRIGGER widget_lead_configs_immutable BEFORE UPDATE OR DELETE ON widget_lead_config_versions FOR EACH ROW EXECUTE FUNCTION reject_widget_lead_history_mutation();
CREATE TRIGGER widget_lead_events_append_only BEFORE UPDATE OR DELETE ON widget_lead_lifecycle_events FOR EACH ROW EXECUTE FUNCTION reject_widget_lead_history_mutation();

ALTER TABLE widget_lead_config_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE widget_lead_config_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE widget_lead_captures ENABLE ROW LEVEL SECURITY; ALTER TABLE widget_lead_captures FORCE ROW LEVEL SECURITY;
ALTER TABLE widget_lead_operations ENABLE ROW LEVEL SECURITY; ALTER TABLE widget_lead_operations FORCE ROW LEVEL SECURITY;
ALTER TABLE widget_lead_lifecycle_events ENABLE ROW LEVEL SECURITY; ALTER TABLE widget_lead_lifecycle_events FORCE ROW LEVEL SECURITY;
CREATE POLICY widget_lead_configs_tenant_policy ON widget_lead_config_versions FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY widget_leads_tenant_policy ON widget_lead_captures FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY widget_lead_operations_tenant_policy ON widget_lead_operations FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
CREATE POLICY widget_lead_events_tenant_policy ON widget_lead_lifecycle_events FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid) WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
REVOKE ALL ON widget_lead_config_versions,widget_lead_captures,widget_lead_operations,widget_lead_lifecycle_events FROM PUBLIC;
REVOKE ALL ON FUNCTION reject_widget_lead_history_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION purge_expired_widget_leads(INTEGER) FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
  GRANT SELECT,INSERT ON widget_lead_config_versions,widget_lead_operations,widget_lead_lifecycle_events TO ai_saas_app;
  GRANT SELECT,INSERT,UPDATE,DELETE ON widget_lead_captures TO ai_saas_app;
  GRANT UPDATE(current_lead_config_id) ON widget_installations TO ai_saas_app;
  GRANT EXECUTE ON FUNCTION purge_expired_widget_leads(INTEGER) TO ai_saas_app;
END IF; END $$;
