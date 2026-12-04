-- Enhance whatsapp_outbound_deliveries to support native media delivery and multi-step message sequencing.

ALTER TABLE whatsapp_outbound_deliveries
  ADD COLUMN IF NOT EXISTS delivery_type VARCHAR(24) NOT NULL DEFAULT 'text' CHECK (delivery_type IN ('text', 'image', 'document')),
  ADD COLUMN IF NOT EXISTS media_url TEXT,
  ADD COLUMN IF NOT EXISTS media_caption TEXT,
  ADD COLUMN IF NOT EXISTS step_order INTEGER NOT NULL DEFAULT 1;

ALTER TABLE whatsapp_outbound_deliveries
  ALTER COLUMN content_ciphertext DROP NOT NULL,
  ALTER COLUMN next_attempt_at DROP NOT NULL;

ALTER TABLE whatsapp_outbound_deliveries
  DROP CONSTRAINT IF EXISTS whatsapp_outbound_deliveries_tenant_id_message_id_key;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'whatsapp_outbound_deliveries_tenant_message_step_unique'
  ) THEN
    ALTER TABLE whatsapp_outbound_deliveries
      ADD CONSTRAINT whatsapp_outbound_deliveries_tenant_message_step_unique UNIQUE (tenant_id, message_id, step_order);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS whatsapp_outbound_deliveries_step_idx
  ON whatsapp_outbound_deliveries (tenant_id, message_id, step_order);

CREATE INDEX IF NOT EXISTS whatsapp_outbound_due_ordered_idx
  ON whatsapp_outbound_deliveries (state, next_attempt_at, step_order, id);
