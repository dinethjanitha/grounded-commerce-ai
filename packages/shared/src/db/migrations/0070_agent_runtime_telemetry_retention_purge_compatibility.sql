-- Permit the trusted conversation retention procedure to remove telemetry by cascade.
-- All ordinary telemetry updates and deletes remain immutable.
CREATE OR REPLACE FUNCTION reject_agent_runtime_telemetry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.conversation_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'agent runtime telemetry is immutable' USING ERRCODE = '55000';
END;
$$;

REVOKE ALL ON FUNCTION reject_agent_runtime_telemetry_mutation() FROM PUBLIC;
