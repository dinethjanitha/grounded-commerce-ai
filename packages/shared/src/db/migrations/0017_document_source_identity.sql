-- MODULE 3.5 hardening: stable document source identity across revised uploads

ALTER TABLE document_imports ADD COLUMN source_identity VARCHAR(80);
UPDATE document_imports i SET source_identity='filename:' || md5(lower(COALESCE(d.original_filename,d.title)))
  FROM documents d WHERE d.id=i.document_id AND d.tenant_id=i.tenant_id;
ALTER TABLE document_imports ALTER COLUMN source_identity SET NOT NULL;
CREATE INDEX idx_document_imports_tenant_source ON document_imports (tenant_id, source_identity, updated_at DESC);

ALTER TABLE document_knowledge_sources ADD COLUMN source_identity VARCHAR(80);
UPDATE document_knowledge_sources s SET source_identity='filename:' || md5(lower(COALESCE(d.original_filename,d.title)))
  FROM documents d WHERE d.id=s.document_id AND d.tenant_id=s.tenant_id;
ALTER TABLE document_knowledge_sources ALTER COLUMN source_identity SET NOT NULL;
ALTER TABLE document_knowledge_sources ADD CONSTRAINT document_sources_tenant_identity_unique UNIQUE (tenant_id, source_identity);
