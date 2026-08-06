-- Cancel index jobs that can no longer be claimed after an embedding generation switch.

UPDATE public.knowledge_jobs AS job
SET status = 'cancelled',
    stage = 'cancelled',
    retryable = FALSE,
    error_code = 'SUPERSEDED_BY_ACTIVE_GENERATION',
    error_message = 'A newer embedding generation replaced this indexing job.',
    next_retry_at = NULL,
    completed_at = CURRENT_TIMESTAMP,
    lease_owner = NULL,
    lease_token = NULL,
    lease_expires_at = NULL,
    heartbeat_at = NULL
FROM public.embedding_index_generations AS generation
WHERE job.generation_id = generation.id
  AND job.job_type = 'index'
  AND job.status IN ('queued', 'processing', 'failed')
  AND generation.status IN ('draining', 'retired', 'failed');

CREATE OR REPLACE FUNCTION activate_embedding_generation_if_ready(p_generation_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  target public.embedding_index_generations%ROWTYPE;
BEGIN
  SELECT * INTO target
  FROM public.embedding_index_generations
  WHERE id = p_generation_id
  FOR UPDATE;

  IF NOT FOUND OR target.status <> 'building' THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.knowledge_jobs
    WHERE generation_id = p_generation_id
      AND job_type = 'index'
      AND status <> 'completed'
  ) THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.knowledge_items AS item
    WHERE item.status = 'published'
      AND NOT EXISTS (
        SELECT 1
        FROM public.knowledge_indexed_revisions AS indexed
        JOIN public.knowledge_item_versions AS version
          ON version.id = indexed.version_id
         AND version.tenant_id = indexed.tenant_id
        WHERE indexed.tenant_id = item.tenant_id
          AND indexed.knowledge_item_id = item.id
          AND indexed.generation_id = p_generation_id
          AND indexed.deactivated_at IS NULL
          AND version.version = item.published_version
          AND indexed.expected_point_count = indexed.actual_point_count
      )
  ) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.embedding_index_generations
  SET status = 'draining',
      draining_at = CURRENT_TIMESTAMP
  WHERE logical_name = target.logical_name
    AND status = 'active';

  UPDATE public.embedding_index_generations
  SET status = 'active',
      activated_at = CURRENT_TIMESTAMP
  WHERE id = p_generation_id
    AND status = 'building';

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  UPDATE public.knowledge_jobs AS job
  SET status = 'cancelled',
      stage = 'cancelled',
      retryable = FALSE,
      error_code = 'SUPERSEDED_BY_ACTIVE_GENERATION',
      error_message = 'A newer embedding generation replaced this indexing job.',
      next_retry_at = NULL,
      completed_at = CURRENT_TIMESTAMP,
      lease_owner = NULL,
      lease_token = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL
  FROM public.embedding_index_generations AS generation
  WHERE job.generation_id = generation.id
    AND job.job_type = 'index'
    AND job.status IN ('queued', 'processing', 'failed')
    AND generation.logical_name = target.logical_name
    AND generation.id <> target.id
    AND generation.status IN ('draining', 'retired', 'failed');

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION activate_embedding_generation_if_ready(UUID) FROM PUBLIC;
