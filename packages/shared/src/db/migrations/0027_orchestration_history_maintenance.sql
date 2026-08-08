-- Permit only the established purge and privileged maintenance contexts to
-- cascade-delete retained orchestration history. Ordinary mutations stay blocked.
CREATE OR REPLACE FUNCTION reject_orchestration_history_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND (
        current_setting('app.conversation_purge', true) = 'on'
        OR current_setting('app.security_record_maintenance', true) = 'on'
    ) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'orchestration history is append-only' USING ERRCODE = '55000';
END; $$;
REVOKE ALL ON FUNCTION reject_orchestration_history_mutation() FROM PUBLIC;
