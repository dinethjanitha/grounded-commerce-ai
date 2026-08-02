-- MODULE 3.5: tenant-isolated hierarchical document extraction and review

ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_import_kind_check;
ALTER TABLE documents ADD CONSTRAINT documents_import_kind_check
  CHECK (import_kind IN ('catalog','faq','document'));

CREATE TABLE document_imports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id UUID NOT NULL,
  ingestion_job_id UUID NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'awaiting_review',
  source_format VARCHAR(20) NOT NULL,
  parser_version VARCHAR(80) NOT NULL,
  title VARCHAR(255) NOT NULL,
  knowledge_kind VARCHAR(20) NOT NULL DEFAULT 'article',
  language VARCHAR(16) NOT NULL DEFAULT 'en',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  valid_chunk_count INTEGER NOT NULL DEFAULT 0,
  warning_chunk_count INTEGER NOT NULL DEFAULT 0,
  excluded_chunk_count INTEGER NOT NULL DEFAULT 0,
  confirmed_by UUID,
  confirmed_at TIMESTAMP WITH TIME ZONE,
  cancelled_by UUID,
  cancelled_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT document_imports_status_check CHECK (status IN ('awaiting_review','confirming','confirmed','cancelled','failed')),
  CONSTRAINT document_imports_format_check CHECK (source_format IN ('pdf','docx','txt','markdown')),
  CONSTRAINT document_imports_kind_check CHECK (knowledge_kind IN ('article','policy')),
  CONSTRAINT document_imports_tenant_document_fkey FOREIGN KEY (tenant_id, document_id)
    REFERENCES documents(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT document_imports_tenant_job_fkey FOREIGN KEY (tenant_id, ingestion_job_id)
    REFERENCES document_ingestion_jobs(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT document_imports_tenant_confirmed_by_fkey FOREIGN KEY (tenant_id, confirmed_by)
    REFERENCES users(tenant_id, id) ON DELETE SET NULL (confirmed_by),
  CONSTRAINT document_imports_tenant_cancelled_by_fkey FOREIGN KEY (tenant_id, cancelled_by)
    REFERENCES users(tenant_id, id) ON DELETE SET NULL (cancelled_by),
  CONSTRAINT document_imports_tenant_job_unique UNIQUE (tenant_id, ingestion_job_id),
  CONSTRAINT document_imports_document_unique UNIQUE (tenant_id, document_id),
  CONSTRAINT document_imports_tenant_id_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX idx_document_imports_tenant_status ON document_imports (tenant_id, status, updated_at DESC);

CREATE TABLE document_import_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_import_id UUID NOT NULL,
  deterministic_chunk_id UUID NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_type VARCHAR(30) NOT NULL,
  content TEXT NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  corrected_content TEXT,
  page_number INTEGER,
  block_index INTEGER NOT NULL,
  heading_title VARCHAR(500),
  parent_heading VARCHAR(500),
  hierarchy_path JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_location JSONB NOT NULL DEFAULT '{}'::jsonb,
  parser_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  estimated_tokens INTEGER NOT NULL,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  review_status VARCHAR(20) NOT NULL DEFAULT 'valid',
  review_decision VARCHAR(20) NOT NULL DEFAULT 'include',
  resolved_by UUID,
  resolved_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT document_chunks_status_check CHECK (review_status IN ('valid','warning','rejected')),
  CONSTRAINT document_chunks_decision_check CHECK (review_decision IN ('include','exclude')),
  CONSTRAINT document_chunks_page_check CHECK (page_number IS NULL OR page_number > 0),
  CONSTRAINT document_chunks_size_check CHECK (char_length(content) BETWEEN 1 AND 1800 AND (corrected_content IS NULL OR char_length(corrected_content) BETWEEN 1 AND 1800)),
  CONSTRAINT document_chunks_tenant_import_fkey FOREIGN KEY (tenant_id, document_import_id)
    REFERENCES document_imports(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT document_chunks_tenant_resolved_by_fkey FOREIGN KEY (tenant_id, resolved_by)
    REFERENCES users(tenant_id, id) ON DELETE SET NULL (resolved_by),
  CONSTRAINT document_chunks_import_index_unique UNIQUE (document_import_id, chunk_index),
  CONSTRAINT document_chunks_import_deterministic_unique UNIQUE (document_import_id, deterministic_chunk_id)
);
CREATE INDEX idx_document_chunks_review ON document_import_chunks
  (tenant_id, document_import_id, review_status, chunk_index);
CREATE INDEX idx_document_chunks_hierarchy ON document_import_chunks
  USING GIN (hierarchy_path);

CREATE TABLE document_knowledge_sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id UUID NOT NULL,
  knowledge_item_id UUID NOT NULL,
  last_import_id UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT document_sources_tenant_document_fkey FOREIGN KEY (tenant_id, document_id)
    REFERENCES documents(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT document_sources_tenant_knowledge_fkey FOREIGN KEY (tenant_id, knowledge_item_id)
    REFERENCES knowledge_items(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT document_sources_tenant_import_fkey FOREIGN KEY (tenant_id, last_import_id)
    REFERENCES document_imports(tenant_id, id) ON DELETE SET NULL (last_import_id),
  UNIQUE (tenant_id, document_id),
  UNIQUE (tenant_id, knowledge_item_id)
);

ALTER TABLE document_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE document_import_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_import_chunks FORCE ROW LEVEL SECURITY;
ALTER TABLE document_knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_knowledge_sources FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_document_imports ON document_imports FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_document_import_chunks ON document_import_chunks FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation_document_knowledge_sources ON document_knowledge_sources FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION claim_document_ingestion_job(p_worker_id TEXT, p_stale_after_seconds INTEGER DEFAULT 300)
RETURNS TABLE (
  job_id UUID, tenant_id UUID, document_id UUID, object_key TEXT, original_filename VARCHAR,
  checksum_sha256 CHAR, file_size_bytes BIGINT, file_extension VARCHAR, lock_token UUID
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
    SELECT j.id FROM public.document_ingestion_jobs j
    JOIN public.documents d ON d.id=j.document_id AND d.tenant_id=j.tenant_id
    WHERE d.import_kind='document' AND d.file_extension IN ('pdf','docx','txt','md')
      AND j.attempts < 5 AND j.available_at <= CURRENT_TIMESTAMP
      AND (j.status='queued' OR (j.status='processing' AND COALESCE(j.heartbeat_at,j.locked_at,j.started_at,j.created_at)
        < CURRENT_TIMESTAMP - make_interval(secs => p_stale_after_seconds)))
    ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1
  ), claimed AS (
    UPDATE public.document_ingestion_jobs j SET status='processing', stage='extracting', progress=10,
      attempts=j.attempts+1, worker_id=p_worker_id, lock_token=uuid_generate_v4(), locked_at=CURRENT_TIMESTAMP,
      heartbeat_at=CURRENT_TIMESTAMP, started_at=COALESCE(j.started_at,CURRENT_TIMESTAMP), error_code=NULL, error_message=NULL
    FROM candidate c WHERE j.id=c.id RETURNING j.*
  )
  SELECT c.id,c.tenant_id,c.document_id,d.object_key,d.original_filename,d.checksum_sha256,d.file_size_bytes,d.file_extension,c.lock_token
  FROM claimed c JOIN public.documents d ON d.id=c.document_id AND d.tenant_id=c.tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION claim_document_ingestion_job(TEXT, INTEGER) FROM PUBLIC;
