-- Tenant-controlled response language presentation. These preferences never
-- change grounding, authorization, tenant isolation, or tool permissions.
ALTER TABLE tenant_assistant_profiles
    ADD COLUMN IF NOT EXISTS language_mode VARCHAR(24) NOT NULL DEFAULT 'follow_customer',
    ADD COLUMN IF NOT EXISTS secondary_locale VARCHAR(10),
    ADD COLUMN IF NOT EXISTS mix_intensity VARCHAR(16) NOT NULL DEFAULT 'light';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_assistant_profiles_language_mode_check') THEN
        ALTER TABLE tenant_assistant_profiles ADD CONSTRAINT tenant_assistant_profiles_language_mode_check
            CHECK (language_mode IN ('follow_customer', 'default_locale', 'mixed'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_assistant_profiles_mix_intensity_check') THEN
        ALTER TABLE tenant_assistant_profiles ADD CONSTRAINT tenant_assistant_profiles_mix_intensity_check
            CHECK (mix_intensity IN ('light', 'balanced', 'strong'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_assistant_profiles_secondary_locale_check') THEN
        ALTER TABLE tenant_assistant_profiles ADD CONSTRAINT tenant_assistant_profiles_secondary_locale_check
            CHECK (secondary_locale IS NULL OR secondary_locale ~ '^[A-Za-z]{2}(-([A-Za-z]{2}|[A-Za-z]{4}))?$');
    END IF;
END $$;
