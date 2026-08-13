-- Multilingual conversation hardening: allow BCP 47 language tags with either
-- a two-letter region or a four-letter script subtag, including si-Latn/ta-Latn.
ALTER TABLE conversations DROP CONSTRAINT conversations_locale_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_locale_check
  CHECK (locale ~ '^[A-Za-z]{2}(-([A-Za-z]{2}|[A-Za-z]{4}))?$');

