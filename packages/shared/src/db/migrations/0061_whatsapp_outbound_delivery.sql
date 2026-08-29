-- Durable provider delivery for assistant and human WhatsApp messages.
ALTER TABLE tenant_whatsapp_connections
  ADD CONSTRAINT tenant_whatsapp_connections_tenant_id_unique UNIQUE (tenant_id, id);
ALTER TABLE conversations ADD COLUMN whatsapp_connection_id UUID;
ALTER TABLE conversations ADD COLUMN whatsapp_recipient_ciphertext TEXT;
ALTER TABLE conversations ADD CONSTRAINT conversations_whatsapp_connection_fkey
  FOREIGN KEY (tenant_id, whatsapp_connection_id) REFERENCES tenant_whatsapp_connections(tenant_id, id) ON DELETE SET NULL;
CREATE INDEX conversations_whatsapp_connection_idx ON conversations(tenant_id, whatsapp_connection_id, updated_at DESC);

CREATE TABLE whatsapp_outbound_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    connection_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    message_id UUID NOT NULL,
    recipient_ciphertext TEXT NOT NULL,
    content_ciphertext TEXT NOT NULL,
    state VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','processing','delivered','retry_scheduled','permanently_failed')),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    provider_message_id VARCHAR(255),
    safe_error_code VARCHAR(60),
    delivered_at TIMESTAMPTZ,
    failed_at TIMESTAMPTZ,
    processing_started_at TIMESTAMPTZ,
    retention_expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, message_id),
    FOREIGN KEY (tenant_id, connection_id) REFERENCES tenant_whatsapp_connections(tenant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, message_id) REFERENCES messages(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX whatsapp_outbound_due_idx ON whatsapp_outbound_deliveries(state, next_attempt_at, id);
ALTER TABLE whatsapp_outbound_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_outbound_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_whatsapp_outbound ON whatsapp_outbound_deliveries
  FOR ALL USING (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=NULLIF(current_setting('app.current_tenant_id',true),'')::uuid);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT SELECT, INSERT, UPDATE ON whatsapp_outbound_deliveries TO ai_saas_app;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION claim_whatsapp_outbound_tenants(p_limit INTEGER DEFAULT 25)
RETURNS TABLE(tenant_id UUID) LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
  SELECT DISTINCT d.tenant_id FROM public.whatsapp_outbound_deliveries d
  WHERE d.state IN ('pending','retry_scheduled') AND d.next_attempt_at <= CURRENT_TIMESTAMP
  LIMIT GREATEST(1, LEAST(p_limit, 100));
$$;
REVOKE ALL ON FUNCTION claim_whatsapp_outbound_tenants(INTEGER) FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN GRANT EXECUTE ON FUNCTION claim_whatsapp_outbound_tenants(INTEGER) TO ai_saas_app; END IF; END $$;
