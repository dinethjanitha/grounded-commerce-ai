-- The media worker updates processing metadata after download. Keep an
-- explicit timestamp for operational visibility and retry diagnostics.
ALTER TABLE conversation_media_attachments
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_media_attachments_processing_status
  ON conversation_media_attachments (tenant_id, processing_status, updated_at DESC);
