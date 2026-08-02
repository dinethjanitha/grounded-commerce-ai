-- MODULE 3.3: tenant-isolated CSV catalog ingestion, review, and stable product sources

ALTER TABLE document_ingestion_jobs
  ADD COLUMN IF NOT EXISTS worker_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS lock_token UUID,
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS available_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE document_ingestion_jobs DROP CONSTRAINT IF EXISTS document_ingestion_jobs_status_check;
ALTER TABLE document_ingestion_jobs ADD CONSTRAINT document_ingestion_jobs_status_check
  CHECK (status IN ('queued','processing','awaiting_review','completed','failed','cancelled'));
CREATE INDEX IF NOT EXISTS idx_document_ingestion_claim
  ON document_ingestion_jobs (available_at, created_at)
  WHERE status IN ('queued','processing');

CREATE TABLE catalog_imports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id UUID NOT NULL,
  ingestion_job_id UUID NOT NULL REFERENCES document_ingestion_jobs(id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL DEFAULT 'awaiting_review',
  encoding VARCHAR(30) NOT NULL,
  delimiter VARCHAR(4) NOT NULL,
  quote_character VARCHAR(4),
  newline_style VARCHAR(20) NOT NULL,
  headers JSONB NOT NULL DEFAULT '[]'::jsonb,
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  mapping_confidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  unmapped_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  ambiguous_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  valid_row_count INTEGER NOT NULL DEFAULT 0,
  warning_row_count INTEGER NOT NULL DEFAULT 0,
  invalid_row_count INTEGER NOT NULL DEFAULT 0,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMP WITH TIME ZONE,
  cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT catalog_imports_status_check CHECK (status IN ('awaiting_review','confirming','confirmed','cancelled','failed')),
  CONSTRAINT catalog_imports_tenant_document_fkey FOREIGN KEY (tenant_id, document_id)
    REFERENCES documents(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT catalog_imports_tenant_job_unique UNIQUE (tenant_id, ingestion_job_id),
  CONSTRAINT catalog_imports_document_unique UNIQUE (tenant_id, document_id),
  CONSTRAINT catalog_imports_tenant_id_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX idx_catalog_imports_tenant_status ON catalog_imports (tenant_id, status, updated_at DESC);

CREATE TABLE catalog_import_rows (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  catalog_import_id UUID NOT NULL REFERENCES catalog_imports(id) ON DELETE CASCADE,
  source_row_number INTEGER NOT NULL,
  source_identity VARCHAR(160),
  source_data JSONB NOT NULL,
  normalized_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  corrections JSONB NOT NULL DEFAULT '{}'::jsonb,
  safe_preview JSONB NOT NULL DEFAULT '{}'::jsonb,
  validation_status VARCHAR(20) NOT NULL,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT catalog_import_rows_status_check CHECK (validation_status IN ('valid','warning','rejected')),
  CONSTRAINT catalog_import_rows_tenant_import_fkey FOREIGN KEY (tenant_id, catalog_import_id)
    REFERENCES catalog_imports(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT catalog_import_rows_source_row_unique UNIQUE (catalog_import_id, source_row_number)
);
CREATE INDEX idx_catalog_rows_import_status ON catalog_import_rows (tenant_id, catalog_import_id, validation_status, source_row_number);

CREATE TABLE catalog_product_sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_identity VARCHAR(160) NOT NULL,
  knowledge_item_id UUID NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
  first_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  last_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  last_import_id UUID REFERENCES catalog_imports(id) ON DELETE SET NULL,
  last_source_row_number INTEGER,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, source_identity),
  UNIQUE (tenant_id, knowledge_item_id)
);

ALTER TABLE catalog_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE catalog_import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_import_rows FORCE ROW LEVEL SECURITY;
ALTER TABLE catalog_product_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_product_sources FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_catalog_imports ON catalog_imports FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_catalog_import_rows ON catalog_import_rows FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_catalog_product_sources ON catalog_product_sources FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION claim_csv_ingestion_job(p_worker_id TEXT, p_stale_after_seconds INTEGER DEFAULT 300)
RETURNS TABLE (
  job_id UUID, tenant_id UUID, document_id UUID, object_key TEXT,
  original_filename VARCHAR, checksum_sha256 CHAR, file_size_bytes BIGINT, lock_token UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF length(trim(p_worker_id)) < 1 OR p_stale_after_seconds < 30 OR p_stale_after_seconds > 3600 THEN
    RAISE EXCEPTION 'Invalid worker claim parameters';
  END IF;
  RETURN QUERY
  WITH candidate AS (
    SELECT j.id
    FROM public.document_ingestion_jobs j
    JOIN public.documents d ON d.id = j.document_id AND d.tenant_id = j.tenant_id
    WHERE d.file_extension = 'csv'
      AND j.attempts < 5
      AND j.available_at <= CURRENT_TIMESTAMP
      AND (j.status = 'queued' OR (
        j.status = 'processing' AND COALESCE(j.heartbeat_at, j.locked_at, j.started_at, j.created_at)
          < CURRENT_TIMESTAMP - make_interval(secs => p_stale_after_seconds)
      ))
    ORDER BY j.created_at
    FOR UPDATE OF j SKIP LOCKED
    LIMIT 1
  ), claimed AS (
    UPDATE public.document_ingestion_jobs j
    SET status = 'processing', stage = 'detecting_format', progress = 10,
        attempts = j.attempts + 1, worker_id = p_worker_id,
        lock_token = uuid_generate_v4(), locked_at = CURRENT_TIMESTAMP,
        heartbeat_at = CURRENT_TIMESTAMP, started_at = COALESCE(j.started_at, CURRENT_TIMESTAMP),
        error_code = NULL, error_message = NULL
    FROM candidate c WHERE j.id = c.id
    RETURNING j.*
  )
  SELECT c.id, c.tenant_id, c.document_id, d.object_key, d.original_filename,
         d.checksum_sha256, d.file_size_bytes, c.lock_token
  FROM claimed c JOIN public.documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION claim_csv_ingestion_job(TEXT, INTEGER) FROM PUBLIC;
