-- MODULE 3.6 hardening: converge generation-neutral publication jobs safely

CREATE OR REPLACE FUNCTION reconcile_embedding_generation(p_generation_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE inserted INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.embedding_index_generations WHERE id=p_generation_id AND status IN ('building','active')) THEN
    RAISE EXCEPTION 'Embedding generation is not eligible for reconciliation';
  END IF;
  INSERT INTO public.knowledge_jobs (tenant_id,knowledge_item_id,version_id,job_type,generation_id,configuration_checksum)
  SELECT i.tenant_id,i.id,v.id,'index',g.id,g.configuration_checksum
  FROM public.embedding_index_generations g
  CROSS JOIN public.knowledge_items i
  JOIN public.knowledge_item_versions v ON v.tenant_id=i.tenant_id AND v.knowledge_item_id=i.id AND v.version=i.published_version
  WHERE g.id=p_generation_id AND i.status='published'
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS inserted=ROW_COUNT;

  UPDATE public.knowledge_jobs neutral SET status='cancelled',stage='cancelled',
    error_code='SUPERSEDED_BY_GENERATION_JOB',error_message='A generation-specific indexing job replaced this pending job.',
    completed_at=CURRENT_TIMESTAMP,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL
  WHERE neutral.job_type='index' AND neutral.generation_id IS NULL AND neutral.status IN ('queued','processing','failed')
    AND EXISTS (SELECT 1 FROM public.knowledge_jobs specific
      WHERE specific.tenant_id=neutral.tenant_id AND specific.version_id=neutral.version_id
        AND specific.generation_id=p_generation_id AND specific.job_type='index');
  RETURN inserted;
END; $$;
REVOKE ALL ON FUNCTION reconcile_embedding_generation(UUID) FROM PUBLIC;
