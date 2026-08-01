-- MODULE 3.2: private object storage metadata and idempotent ingestion jobs

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS original_filename VARCHAR(255),
  ADD COLUMN IF NOT EXISTS file_extension VARCHAR(12),
  ADD COLUMN IF NOT EXISTS mime_type VARCHAR(120),
  ADD COLUMN IF NOT EXISTS object_key TEXT,
  ADD COLUMN IF NOT EXISTS checksum_sha256 CHAR(64),
  ADD COLUMN IF NOT EXISTS upload_expires_at TIMESTAMP WITH TIME ZONE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_documents_tenant_checksum
  ON documents (tenant_id, checksum_sha256) WHERE checksum_sha256 IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_documents_object_key
  ON documents (object_key) WHERE object_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS document_ingestion_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  stage VARCHAR(40) NOT NULL DEFAULT 'queued',
  progress SMALLINT NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code VARCHAR(80),
  error_message TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  CONSTRAINT document_ingestion_jobs_status_check CHECK (status IN ('queued','processing','completed','failed')),
  CONSTRAINT document_ingestion_jobs_progress_check CHECK (progress BETWEEN 0 AND 100),
  CONSTRAINT document_ingestion_jobs_tenant_document_fkey FOREIGN KEY (tenant_id, document_id)
    REFERENCES documents(tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_document_ingestion_active
  ON document_ingestion_jobs (tenant_id, document_id)
  WHERE status IN ('queued','processing');
CREATE INDEX IF NOT EXISTS idx_document_ingestion_tenant_created
  ON document_ingestion_jobs (tenant_id, created_at DESC);

ALTER TABLE document_ingestion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_ingestion_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_document_ingestion_jobs ON document_ingestion_jobs;
CREATE POLICY tenant_isolation_document_ingestion_jobs ON document_ingestion_jobs FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_tenant_id_id_key;
ALTER TABLE documents ADD CONSTRAINT documents_tenant_id_id_key UNIQUE (tenant_id, id);
