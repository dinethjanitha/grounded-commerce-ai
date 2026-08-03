-- MODULE 3.6: provider-neutral embedding generations and durable Qdrant indexing

CREATE TABLE embedding_index_generations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  logical_name VARCHAR(80) NOT NULL DEFAULT 'tenant_knowledge',
  physical_collection_name VARCHAR(160) NOT NULL UNIQUE,
  generation INTEGER NOT NULL,
  provider VARCHAR(40) NOT NULL,
  model VARCHAR(120) NOT NULL,
  dimension INTEGER NOT NULL,
  distance_metric VARCHAR(20) NOT NULL,
  document_input_mode VARCHAR(30),
  query_input_mode VARCHAR(30),
  configuration_checksum CHAR(64) NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'building',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at TIMESTAMP WITH TIME ZONE,
  draining_at TIMESTAMP WITH TIME ZONE,
  retired_at TIMESTAMP WITH TIME ZONE,
  failure_code VARCHAR(80),
  failure_message VARCHAR(500),
  CONSTRAINT embedding_generation_number_unique UNIQUE (logical_name, generation),
  CONSTRAINT embedding_generation_dimension_check CHECK (dimension BETWEEN 1 AND 8192),
  CONSTRAINT embedding_generation_distance_check CHECK (distance_metric IN ('Cosine','Dot','Euclid','Manhattan')),
  CONSTRAINT embedding_generation_status_check CHECK (status IN ('building','active','draining','failed','retired'))
);
CREATE UNIQUE INDEX embedding_one_active_logical_index
  ON embedding_index_generations (logical_name) WHERE status='active';
CREATE INDEX embedding_generations_status_created
  ON embedding_index_generations (status, created_at DESC);

ALTER TABLE knowledge_jobs
  ADD COLUMN generation_id UUID REFERENCES embedding_index_generations(id) ON DELETE SET NULL,
  ADD COLUMN available_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN lease_owner VARCHAR(160),
  ADD COLUMN lease_token UUID,
  ADD COLUMN lease_expires_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN heartbeat_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN cancellation_requested_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN expected_point_count INTEGER,
  ADD COLUMN actual_point_count INTEGER,
  ADD COLUMN content_checksum CHAR(64),
  ADD COLUMN configuration_checksum CHAR(64),
  ADD COLUMN retryable BOOLEAN,
  ADD COLUMN next_retry_at TIMESTAMP WITH TIME ZONE;
CREATE UNIQUE INDEX knowledge_versions_tenant_id_id_unique
  ON knowledge_item_versions (tenant_id,id);
ALTER TABLE knowledge_jobs DROP CONSTRAINT knowledge_jobs_knowledge_item_id_fkey;
ALTER TABLE knowledge_jobs DROP CONSTRAINT knowledge_jobs_version_id_fkey;
ALTER TABLE knowledge_jobs ADD CONSTRAINT knowledge_jobs_tenant_item_fkey
  FOREIGN KEY (tenant_id,knowledge_item_id) REFERENCES knowledge_items(tenant_id,id) ON DELETE SET NULL (knowledge_item_id);
ALTER TABLE knowledge_jobs ADD CONSTRAINT knowledge_jobs_tenant_version_fkey
  FOREIGN KEY (tenant_id,version_id) REFERENCES knowledge_item_versions(tenant_id,id) ON DELETE SET NULL (version_id);
ALTER TABLE knowledge_jobs DROP CONSTRAINT knowledge_jobs_status_check;
ALTER TABLE knowledge_jobs ADD CONSTRAINT knowledge_jobs_status_check
  CHECK (status IN ('queued','processing','completed','failed','cancelled'));
ALTER TABLE knowledge_jobs ADD CONSTRAINT knowledge_jobs_attempts_check
  CHECK (attempts >= 0 AND max_attempts BETWEEN 1 AND 20 AND attempts <= max_attempts);
ALTER TABLE knowledge_jobs ADD CONSTRAINT knowledge_jobs_counts_check
  CHECK ((expected_point_count IS NULL OR expected_point_count >= 0) AND (actual_point_count IS NULL OR actual_point_count >= 0));
CREATE INDEX idx_knowledge_jobs_claim
  ON knowledge_jobs (status, available_at, created_at) WHERE status IN ('queued','processing');
CREATE UNIQUE INDEX knowledge_index_job_generation_unique
  ON knowledge_jobs (tenant_id, version_id, generation_id)
  WHERE job_type='index' AND version_id IS NOT NULL AND generation_id IS NOT NULL;
CREATE UNIQUE INDEX knowledge_delete_job_active_unique
  ON knowledge_jobs (tenant_id, knowledge_item_id)
  WHERE job_type='delete' AND status IN ('queued','processing') AND knowledge_item_id IS NOT NULL;

CREATE TABLE knowledge_indexed_revisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  knowledge_item_id UUID NOT NULL,
  version_id UUID NOT NULL,
  generation_id UUID NOT NULL REFERENCES embedding_index_generations(id) ON DELETE RESTRICT,
  content_checksum CHAR(64) NOT NULL,
  configuration_checksum CHAR(64) NOT NULL,
  expected_point_count INTEGER NOT NULL,
  actual_point_count INTEGER NOT NULL,
  indexed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deactivated_at TIMESTAMP WITH TIME ZONE,
  CONSTRAINT indexed_revision_tenant_item_fkey FOREIGN KEY (tenant_id, knowledge_item_id)
    REFERENCES knowledge_items(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT indexed_revision_tenant_version_fkey FOREIGN KEY (tenant_id, version_id)
    REFERENCES knowledge_item_versions(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT indexed_revision_count_check CHECK (expected_point_count >= 0 AND actual_point_count >= 0),
  UNIQUE (tenant_id, version_id, generation_id),
  UNIQUE (tenant_id, knowledge_item_id, version_id, generation_id)
);
CREATE UNIQUE INDEX knowledge_one_active_revision_per_generation
  ON knowledge_indexed_revisions (tenant_id, knowledge_item_id, generation_id)
  WHERE deactivated_at IS NULL;
CREATE INDEX knowledge_indexed_revision_lifecycle
  ON knowledge_indexed_revisions (tenant_id, knowledge_item_id, generation_id, deactivated_at);
ALTER TABLE knowledge_indexed_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_indexed_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_knowledge_indexed_revisions ON knowledge_indexed_revisions FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION claim_knowledge_job(p_worker_id TEXT, p_generation_id UUID, p_stale_after_seconds INTEGER DEFAULT 300)
RETURNS TABLE (job_id UUID, tenant_id UUID, knowledge_item_id UUID, version_id UUID, job_type VARCHAR,
  generation_id UUID, lease_token UUID, attempts INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF length(trim(p_worker_id)) < 1 OR p_stale_after_seconds < 30 OR p_stale_after_seconds > 3600 THEN
    RAISE EXCEPTION 'Invalid knowledge worker claim parameters';
  END IF;
  RETURN QUERY
  WITH candidate AS (
    SELECT j.id FROM public.knowledge_jobs j
    WHERE j.attempts < j.max_attempts AND j.available_at <= CURRENT_TIMESTAMP
      AND (j.status='queued' OR (j.status='processing' AND COALESCE(j.heartbeat_at,j.lease_expires_at,j.started_at,j.created_at)
        < CURRENT_TIMESTAMP - make_interval(secs=>p_stale_after_seconds)))
      AND (j.job_type='delete' OR j.generation_id IS NULL OR j.generation_id=p_generation_id)
    ORDER BY j.created_at FOR UPDATE SKIP LOCKED LIMIT 1
  ), claimed AS (
    UPDATE public.knowledge_jobs j SET status='processing',stage='claiming',progress=5,attempts=j.attempts+1,
      generation_id=CASE WHEN j.job_type='index' THEN COALESCE(j.generation_id,p_generation_id) ELSE j.generation_id END,
      lease_owner=p_worker_id,lease_token=uuid_generate_v4(),lease_expires_at=CURRENT_TIMESTAMP+make_interval(secs=>p_stale_after_seconds),
      heartbeat_at=CURRENT_TIMESTAMP,started_at=COALESCE(j.started_at,CURRENT_TIMESTAMP),error_code=NULL,error_message=NULL,retryable=NULL
    FROM candidate c WHERE j.id=c.id RETURNING j.*
  ) SELECT c.id,c.tenant_id,c.knowledge_item_id,c.version_id,c.job_type,c.generation_id,c.lease_token,c.attempts FROM claimed c;
END; $$;
REVOKE ALL ON FUNCTION claim_knowledge_job(TEXT,UUID,INTEGER) FROM PUBLIC;

CREATE OR REPLACE FUNCTION heartbeat_knowledge_job(p_job_id UUID,p_lease_token UUID,p_stage TEXT,p_progress INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE changed INTEGER;
BEGIN
  UPDATE public.knowledge_jobs SET stage=left(p_stage,40),progress=p_progress,heartbeat_at=CURRENT_TIMESTAMP,
    lease_expires_at=CURRENT_TIMESTAMP+INTERVAL '5 minutes'
  WHERE id=p_job_id AND lease_token=p_lease_token AND status='processing' AND p_progress BETWEEN 0 AND 99;
  GET DIAGNOSTICS changed=ROW_COUNT; RETURN changed=1;
END; $$;
REVOKE ALL ON FUNCTION heartbeat_knowledge_job(UUID,UUID,TEXT,INTEGER) FROM PUBLIC;
