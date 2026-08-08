-- Module 5.5 follow-up: assignments require controlled status transitions.
-- DELETE remains denied and terminal history remains protected by
-- assignment_history_immutable from migration 0030.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_saas_app') THEN
    GRANT UPDATE ON conversation_assignments TO ai_saas_app;
  END IF;
END $$;
