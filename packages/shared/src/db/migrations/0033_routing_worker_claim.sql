CREATE OR REPLACE FUNCTION claim_routing_tenants(p_limit INTEGER DEFAULT 100)
RETURNS TABLE(tenant_id UUID) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 100 THEN RAISE EXCEPTION 'invalid routing tenant limit'; END IF;
  RETURN QUERY SELECT DISTINCT h.tenant_id FROM public.handoff_requests h
    WHERE h.status IN ('requested','queued') ORDER BY h.tenant_id LIMIT p_limit;
END;
$$;
REVOKE ALL ON FUNCTION claim_routing_tenants(INTEGER) FROM PUBLIC;
