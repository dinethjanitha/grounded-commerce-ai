-- MODULE 3.4: tenant-isolated FAQ ingestion, review, and stable FAQ sources

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS import_kind VARCHAR(20) NOT NULL DEFAULT 'catalog';
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_import_kind_check;
ALTER TABLE documents ADD CONSTRAINT documents_import_kind_check
  CHECK (import_kind IN ('catalog','faq'));

CREATE TABLE faq_imports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id UUID NOT NULL,
  ingestion_job_id UUID NOT NULL REFERENCES document_ingestion_jobs(id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL DEFAULT 'awaiting_review',
  source_format VARCHAR(20) NOT NULL,
  encoding VARCHAR(30),
  delimiter VARCHAR(4),
  quote_character VARCHAR(4),
  newline_style VARCHAR(20),
  headers JSONB NOT NULL DEFAULT '[]'::jsonb,
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  mapping_confidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  unmapped_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  ambiguous_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  valid_pair_count INTEGER NOT NULL DEFAULT 0,
  warning_pair_count INTEGER NOT NULL DEFAULT 0,
  invalid_pair_count INTEGER NOT NULL DEFAULT 0,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMP WITH TIME ZONE,
  cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT faq_imports_status_check CHECK (status IN ('awaiting_review','confirming','confirmed','cancelled','failed')),
  CONSTRAINT faq_imports_source_format_check CHECK (source_format IN ('csv','qa_text','headings')),
  CONSTRAINT faq_imports_tenant_document_fkey FOREIGN KEY (tenant_id, document_id)
    REFERENCES documents(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT faq_imports_tenant_job_unique UNIQUE (tenant_id, ingestion_job_id),
  CONSTRAINT faq_imports_document_unique UNIQUE (tenant_id, document_id),
  CONSTRAINT faq_imports_tenant_id_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX idx_faq_imports_tenant_status ON faq_imports (tenant_id, status, updated_at DESC);

CREATE TABLE faq_import_pairs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  faq_import_id UUID NOT NULL REFERENCES faq_imports(id) ON DELETE CASCADE,
  source_pair_number INTEGER NOT NULL,
  source_identity VARCHAR(160),
  source_data JSONB NOT NULL,
  normalized_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  corrections JSONB NOT NULL DEFAULT '{}'::jsonb,
  safe_preview JSONB NOT NULL DEFAULT '{}'::jsonb,
  validation_status VARCHAR(20) NOT NULL,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  duplicate_of INTEGER,
  conflict_with INTEGER,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT faq_import_pairs_status_check CHECK (validation_status IN ('valid','warning','rejected')),
  CONSTRAINT faq_import_pairs_tenant_import_fkey FOREIGN KEY (tenant_id, faq_import_id)
    REFERENCES faq_imports(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT faq_import_pairs_source_pair_unique UNIQUE (faq_import_id, source_pair_number)
);
CREATE INDEX idx_faq_pairs_import_status ON faq_import_pairs (tenant_id, faq_import_id, validation_status, source_pair_number);

CREATE TABLE faq_sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_identity VARCHAR(160) NOT NULL,
  knowledge_item_id UUID NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
  first_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  last_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  last_import_id UUID REFERENCES faq_imports(id) ON DELETE SET NULL,
  last_source_pair_number INTEGER,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, source_identity),
  UNIQUE (tenant_id, knowledge_item_id)
);

ALTER TABLE faq_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE faq_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE faq_import_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE faq_import_pairs FORCE ROW LEVEL SECURITY;
ALTER TABLE faq_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE faq_sources FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_faq_imports ON faq_imports FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_faq_import_pairs ON faq_import_pairs FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_faq_sources ON faq_sources FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION claim_faq_ingestion_job(p_worker_id TEXT, p_stale_after_seconds INTEGER DEFAULT 300)
RETURNS TABLE (
  job_id UUID, tenant_id UUID, document_id UUID, object_key TEXT,
  original_filename VARCHAR, checksum_sha256 CHAR, file_size_bytes BIGINT, file_extension VARCHAR, lock_token UUID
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
    WHERE d.import_kind = 'faq'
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
         d.checksum_sha256, d.file_size_bytes, d.file_extension, c.lock_token
  FROM claimed c JOIN public.documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION claim_faq_ingestion_job(TEXT, INTEGER) FROM PUBLIC;

-- Restrict the existing CSV catalog claim to catalog-tagged uploads now that a CSV
-- may also be explicitly tagged as an FAQ source via documents.import_kind.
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
      AND d.import_kind = 'catalog'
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
