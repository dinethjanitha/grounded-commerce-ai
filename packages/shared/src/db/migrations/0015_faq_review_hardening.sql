-- MODULE 3.4 hardening: tenant integrity and explicit FAQ review decisions

ALTER TABLE faq_imports
  DROP CONSTRAINT IF EXISTS faq_imports_ingestion_job_id_fkey,
  DROP CONSTRAINT IF EXISTS faq_imports_confirmed_by_fkey,
  DROP CONSTRAINT IF EXISTS faq_imports_cancelled_by_fkey;

ALTER TABLE faq_imports
  ADD CONSTRAINT faq_imports_tenant_job_fkey
    FOREIGN KEY (tenant_id, ingestion_job_id)
    REFERENCES document_ingestion_jobs (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT faq_imports_tenant_confirmed_by_fkey
    FOREIGN KEY (tenant_id, confirmed_by)
    REFERENCES users (tenant_id, id) ON DELETE SET NULL (confirmed_by),
  ADD CONSTRAINT faq_imports_tenant_cancelled_by_fkey
    FOREIGN KEY (tenant_id, cancelled_by)
    REFERENCES users (tenant_id, id) ON DELETE SET NULL (cancelled_by);

ALTER TABLE faq_import_pairs
  ADD COLUMN review_decision VARCHAR(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN confidence NUMERIC(4,3) NOT NULL DEFAULT 1.000,
  ADD COLUMN resolved_by UUID,
  ADD COLUMN resolved_at TIMESTAMP WITH TIME ZONE,
  ADD CONSTRAINT faq_import_pairs_review_decision_check
    CHECK (review_decision IN ('pending','include','exclude')),
  ADD CONSTRAINT faq_import_pairs_confidence_check
    CHECK (confidence >= 0 AND confidence <= 1),
  ADD CONSTRAINT faq_import_pairs_tenant_resolved_by_fkey
    FOREIGN KEY (tenant_id, resolved_by)
    REFERENCES users (tenant_id, id) ON DELETE SET NULL (resolved_by);

CREATE INDEX idx_faq_pairs_import_review
  ON faq_import_pairs (tenant_id, faq_import_id, review_decision, source_pair_number);

ALTER TABLE faq_sources
  DROP CONSTRAINT IF EXISTS faq_sources_knowledge_item_id_fkey,
  DROP CONSTRAINT IF EXISTS faq_sources_first_document_id_fkey,
  DROP CONSTRAINT IF EXISTS faq_sources_last_document_id_fkey,
  DROP CONSTRAINT IF EXISTS faq_sources_last_import_id_fkey;

ALTER TABLE faq_sources
  ADD CONSTRAINT faq_sources_tenant_knowledge_fkey
    FOREIGN KEY (tenant_id, knowledge_item_id)
    REFERENCES knowledge_items (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT faq_sources_tenant_first_document_fkey
    FOREIGN KEY (tenant_id, first_document_id)
    REFERENCES documents (tenant_id, id) ON DELETE SET NULL (first_document_id),
  ADD CONSTRAINT faq_sources_tenant_last_document_fkey
    FOREIGN KEY (tenant_id, last_document_id)
    REFERENCES documents (tenant_id, id) ON DELETE SET NULL (last_document_id),
  ADD CONSTRAINT faq_sources_tenant_last_import_fkey
    FOREIGN KEY (tenant_id, last_import_id)
    REFERENCES faq_imports (tenant_id, id) ON DELETE SET NULL (last_import_id);
