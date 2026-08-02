-- MODULE 3.2 prerequisite: 0011 declares a composite document foreign key before
-- adding its referenced key. This immutable, ordered prerequisite keeps 0011 unchanged.

CREATE UNIQUE INDEX uq_documents_tenant_id_id_prerequisite
  ON documents (tenant_id, id);
