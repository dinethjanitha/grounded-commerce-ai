-- MODULE 3.6 hardening: bounded platform-wide reconciliation without granting BYPASSRLS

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
  RETURN inserted;
END; $$;
REVOKE ALL ON FUNCTION reconcile_embedding_generation(UUID) FROM PUBLIC;

CREATE OR REPLACE FUNCTION activate_embedding_generation_if_ready(p_generation_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE target public.embedding_index_generations%ROWTYPE;
BEGIN
  SELECT * INTO target FROM public.embedding_index_generations WHERE id=p_generation_id FOR UPDATE;
  IF NOT FOUND OR target.status <> 'building' THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM public.knowledge_jobs WHERE generation_id=p_generation_id AND job_type='index' AND status <> 'completed') THEN RETURN FALSE; END IF;
  IF EXISTS (
    SELECT 1 FROM public.knowledge_items i WHERE i.status='published' AND NOT EXISTS (
      SELECT 1 FROM public.knowledge_indexed_revisions r
      JOIN public.knowledge_item_versions v ON v.id=r.version_id AND v.tenant_id=r.tenant_id
      WHERE r.tenant_id=i.tenant_id AND r.knowledge_item_id=i.id AND r.generation_id=p_generation_id
        AND r.deactivated_at IS NULL AND v.version=i.published_version AND r.expected_point_count=r.actual_point_count
    )
  ) THEN RETURN FALSE; END IF;
  UPDATE public.embedding_index_generations SET status='draining',draining_at=CURRENT_TIMESTAMP
    WHERE logical_name=target.logical_name AND status='active';
  UPDATE public.embedding_index_generations SET status='active',activated_at=CURRENT_TIMESTAMP
    WHERE id=p_generation_id AND status='building';
  RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION activate_embedding_generation_if_ready(UUID) FROM PUBLIC;
