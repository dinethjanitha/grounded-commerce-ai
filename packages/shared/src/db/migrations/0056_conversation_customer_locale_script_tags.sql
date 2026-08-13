-- Keep customer locale persistence aligned with conversation locale persistence.
-- Both accept BCP 47 language tags with a region or script subtag.
ALTER TABLE conversation_customers DROP CONSTRAINT conversation_customers_locale_check;
ALTER TABLE conversation_customers ADD CONSTRAINT conversation_customers_locale_check
  CHECK (locale ~ '^[A-Za-z]{2}(-([A-Za-z]{2}|[A-Za-z]{4}))?$');

