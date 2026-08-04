-- Preserve usage append-only semantics while allowing the established tenant
-- ON DELETE CASCADE lifecycle cleanup after the parent row is gone.
CREATE OR REPLACE FUNCTION reject_usage_log_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = OLD.tenant_id) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'usage history is append-only' USING ERRCODE = '55000';
END;
$$;
