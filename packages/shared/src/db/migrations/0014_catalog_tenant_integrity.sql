-- MODULE 3.3 hardening: enforce tenant-scoped catalog relationships without changing 0012

CREATE UNIQUE INDEX IF NOT EXISTS uq_document_ingestion_jobs_tenant_id_id
  ON document_ingestion_jobs (tenant_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_items_tenant_id_id
  ON knowledge_items (tenant_id, id);

ALTER TABLE catalog_imports
  DROP CONSTRAINT IF EXISTS catalog_imports_ingestion_job_id_fkey,
  DROP CONSTRAINT IF EXISTS catalog_imports_confirmed_by_fkey,
  DROP CONSTRAINT IF EXISTS catalog_imports_cancelled_by_fkey;

ALTER TABLE catalog_imports
  ADD CONSTRAINT catalog_imports_tenant_job_fkey
    FOREIGN KEY (tenant_id, ingestion_job_id)
    REFERENCES document_ingestion_jobs (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT catalog_imports_tenant_confirmed_by_fkey
    FOREIGN KEY (tenant_id, confirmed_by)
    REFERENCES users (tenant_id, id) ON DELETE SET NULL (confirmed_by),
  ADD CONSTRAINT catalog_imports_tenant_cancelled_by_fkey
    FOREIGN KEY (tenant_id, cancelled_by)
    REFERENCES users (tenant_id, id) ON DELETE SET NULL (cancelled_by);

ALTER TABLE catalog_product_sources
  DROP CONSTRAINT IF EXISTS catalog_product_sources_knowledge_item_id_fkey,
  DROP CONSTRAINT IF EXISTS catalog_product_sources_first_document_id_fkey,
  DROP CONSTRAINT IF EXISTS catalog_product_sources_last_document_id_fkey,
  DROP CONSTRAINT IF EXISTS catalog_product_sources_last_import_id_fkey;

ALTER TABLE catalog_product_sources
  ADD CONSTRAINT catalog_product_sources_tenant_knowledge_fkey
    FOREIGN KEY (tenant_id, knowledge_item_id)
    REFERENCES knowledge_items (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT catalog_product_sources_tenant_first_document_fkey
    FOREIGN KEY (tenant_id, first_document_id)
    REFERENCES documents (tenant_id, id) ON DELETE SET NULL (first_document_id),
  ADD CONSTRAINT catalog_product_sources_tenant_last_document_fkey
    FOREIGN KEY (tenant_id, last_document_id)
    REFERENCES documents (tenant_id, id) ON DELETE SET NULL (last_document_id),
  ADD CONSTRAINT catalog_product_sources_tenant_last_import_fkey
    FOREIGN KEY (tenant_id, last_import_id)
    REFERENCES catalog_imports (tenant_id, id) ON DELETE SET NULL (last_import_id);
