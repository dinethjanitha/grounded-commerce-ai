-- MODULE 7: MULTIMODAL CONVERSATIONAL COMMERCE
-- Orders, Media Attachments, Bank Accounts, Bank Slip Verifications, and Asynchronous Processing Jobs

-- 1. Tenant Bank Accounts (Authorized Beneficiary Whitelist)
CREATE TABLE IF NOT EXISTS tenant_bank_accounts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bank_name VARCHAR(128) NOT NULL,
  account_number VARCHAR(64) NOT NULL,
  account_name VARCHAR(255) NOT NULL,
  branch_name VARCHAR(128),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tenant_bank_accounts_acc_unique UNIQUE (tenant_id, bank_name, account_number),
  CONSTRAINT tenant_bank_accounts_tenant_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_tenant_bank_accounts ON tenant_bank_accounts (tenant_id, is_active);

-- 2. Commerce Orders (Deterministic State Machine)
CREATE TABLE IF NOT EXISTS commerce_orders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL,
  customer_id UUID REFERENCES conversation_customers(id) ON DELETE SET NULL,
  order_number VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'draft',
  payment_method VARCHAR(32) NOT NULL DEFAULT 'bank_transfer',
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  currency VARCHAR(8) NOT NULL DEFAULT 'LKR',
  shipping_name VARCHAR(128),
  shipping_phone VARCHAR(32),
  shipping_address VARCHAR(500),
  shipping_city VARCHAR(128),
  shipping_district VARCHAR(128),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT commerce_orders_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT commerce_orders_number_unique UNIQUE (tenant_id, order_number),
  CONSTRAINT fk_commerce_orders_conversation FOREIGN KEY (tenant_id, conversation_id)
    REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_order_status CHECK (status IN (
    'draft', 'pending_payment', 'payment_review', 'payment_verified',
    'confirmed', 'dispatched', 'delivered', 'cancelled', 'rejected'
  )),
  CONSTRAINT chk_payment_method CHECK (payment_method IN (
    'cod', 'bank_transfer', 'online'
  ))
);
CREATE INDEX IF NOT EXISTS idx_commerce_orders_tenant_status ON commerce_orders (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commerce_orders_conversation ON commerce_orders (tenant_id, conversation_id);

-- 3. Conversation Media Attachments (Integrated with Existing Messages Model)
CREATE TABLE IF NOT EXISTS conversation_media_attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL,
  message_id UUID,
  media_type VARCHAR(32) NOT NULL,
  mime_type VARCHAR(128) NOT NULL,
  file_size INTEGER NOT NULL,
  whatsapp_media_id VARCHAR(128) NOT NULL,
  storage_path TEXT,
  transcription TEXT,
  extracted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  processing_status VARCHAR(32) NOT NULL DEFAULT 'queued',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT conversation_media_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT conversation_media_wa_unique UNIQUE (tenant_id, whatsapp_media_id),
  CONSTRAINT fk_media_conversation FOREIGN KEY (tenant_id, conversation_id)
    REFERENCES conversations(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_media_message FOREIGN KEY (tenant_id, message_id)
    REFERENCES messages(tenant_id, id) ON DELETE SET NULL,
  CONSTRAINT chk_media_type CHECK (media_type IN ('image', 'audio', 'document')),
  CONSTRAINT chk_media_processing_status CHECK (processing_status IN ('queued', 'processing', 'completed', 'failed'))
);
CREATE INDEX IF NOT EXISTS idx_media_attachments_lookup ON conversation_media_attachments (tenant_id, conversation_id, created_at DESC);

-- 4. Bank Slip Verifications (Audit Ledger & Anti-Replay)
CREATE TABLE IF NOT EXISTS bank_slip_verifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id UUID,
  media_attachment_id UUID NOT NULL,
  payment_rail VARCHAR(32) NOT NULL DEFAULT 'bank_transfer',
  bank_name VARCHAR(128) NOT NULL,
  transaction_reference VARCHAR(128) NOT NULL,
  recipient_account_masked VARCHAR(64),
  recipient_account_encrypted TEXT,
  amount NUMERIC(12,2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'LKR',
  transferred_at TIMESTAMP WITH TIME ZONE,
  verification_status VARCHAR(32) NOT NULL DEFAULT 'extracted',
  confidence NUMERIC(4,3) NOT NULL DEFAULT 1.000,
  raw_ocr_redacted JSONB NOT NULL DEFAULT '{}'::jsonb,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMP WITH TIME ZONE,
  review_notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT bank_slip_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT fk_bank_slip_order FOREIGN KEY (tenant_id, order_id)
    REFERENCES commerce_orders(tenant_id, id) ON DELETE SET NULL,
  CONSTRAINT fk_bank_slip_media FOREIGN KEY (tenant_id, media_attachment_id)
    REFERENCES conversation_media_attachments(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_verification_status CHECK (verification_status IN (
    'unprocessed', 'extracted', 'needs_review', 'verified', 'rejected',
    'duplicate_reference', 'unmatched_beneficiary', 'mismatched_amount'
  ))
);
CREATE INDEX IF NOT EXISTS idx_bank_slip_order ON bank_slip_verifications (tenant_id, order_id);

-- Global Platform-Wide Replay Protection for Verified Records (Tuple: rail + bank + ref)
CREATE UNIQUE INDEX IF NOT EXISTS idx_bank_slip_global_verified_ref 
  ON bank_slip_verifications (LOWER(TRIM(payment_rail)), LOWER(TRIM(bank_name)), LOWER(TRIM(transaction_reference))) 
  WHERE verification_status = 'verified';

-- 5. Media Processing Jobs (Durable Asynchronous Worker Queue)
CREATE TABLE IF NOT EXISTS media_processing_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  media_attachment_id UUID NOT NULL,
  job_type VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'queued',
  worker_id VARCHAR(120),
  lock_token UUID,
  locked_at TIMESTAMP WITH TIME ZONE,
  heartbeat_at TIMESTAMP WITH TIME ZONE,
  available_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  error_details JSONB,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT media_jobs_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT fk_media_jobs_attachment FOREIGN KEY (tenant_id, media_attachment_id)
    REFERENCES conversation_media_attachments(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_media_job_status CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  CONSTRAINT chk_media_job_type CHECK (job_type IN ('audio_transcription', 'product_vision', 'slip_verification'))
);
CREATE INDEX IF NOT EXISTS idx_media_jobs_claim 
  ON media_processing_jobs (available_at, created_at) 
  WHERE status IN ('queued', 'processing');

-- Worker Claim Function for Media Processing
CREATE OR REPLACE FUNCTION claim_media_processing_job(p_worker_id TEXT, p_batch_size INTEGER)
RETURNS TABLE (
  job_id UUID,
  tenant_id UUID,
  media_attachment_id UUID,
  job_type VARCHAR(32),
  attempts INTEGER
) AS $$
DECLARE
  v_lock_token UUID := uuid_generate_v4();
BEGIN
  RETURN QUERY
  WITH available_jobs AS (
    SELECT id
    FROM media_processing_jobs
    WHERE (status = 'queued' AND available_at <= CURRENT_TIMESTAMP)
       OR (status = 'processing' AND heartbeat_at < CURRENT_TIMESTAMP - INTERVAL '3 minutes')
    ORDER BY available_at ASC, created_at ASC
    LIMIT GREATEST(p_batch_size, 1)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE media_processing_jobs j
  SET status = 'processing',
      worker_id = p_worker_id,
      lock_token = v_lock_token,
      locked_at = CURRENT_TIMESTAMP,
      heartbeat_at = CURRENT_TIMESTAMP,
      attempts = j.attempts + 1,
      updated_at = CURRENT_TIMESTAMP
  FROM available_jobs
  WHERE j.id = available_jobs.id
  RETURNING j.id, j.tenant_id, j.media_attachment_id, j.job_type, j.attempts;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Enable Row Level Security (RLS) on all 5 tables
ALTER TABLE tenant_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_media_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_slip_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_processing_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_bank_accounts ON tenant_bank_accounts;
CREATE POLICY tenant_isolation_bank_accounts ON tenant_bank_accounts
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_orders ON commerce_orders;
CREATE POLICY tenant_isolation_orders ON commerce_orders
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_media ON conversation_media_attachments;
CREATE POLICY tenant_isolation_media ON conversation_media_attachments
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_slips ON bank_slip_verifications;
CREATE POLICY tenant_isolation_slips ON bank_slip_verifications
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation_media_jobs ON media_processing_jobs;
CREATE POLICY tenant_isolation_media_jobs ON media_processing_jobs
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

-- Grant permissions to application role if it exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_saas_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_bank_accounts TO ai_saas_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON commerce_orders TO ai_saas_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON conversation_media_attachments TO ai_saas_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON bank_slip_verifications TO ai_saas_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON media_processing_jobs TO ai_saas_app;
        GRANT EXECUTE ON FUNCTION claim_media_processing_job(TEXT, INTEGER) TO ai_saas_app;
    END IF;
END $$;
