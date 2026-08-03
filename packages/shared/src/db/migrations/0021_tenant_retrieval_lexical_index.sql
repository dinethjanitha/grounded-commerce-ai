-- MODULE 4.1: rebuildable tenant-scoped lexical representation for hybrid retrieval

CREATE TABLE knowledge_lexical_chunks (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  knowledge_item_id UUID NOT NULL,
  version_id UUID NOT NULL,
  generation_id UUID NOT NULL REFERENCES embedding_index_generations(id) ON DELETE CASCADE,
  chunk_id VARCHAR(160) NOT NULL,
  chunk_type VARCHAR(40) NOT NULL,
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  language VARCHAR(16) NOT NULL DEFAULT 'en',
  category VARCHAR(200),
  source VARCHAR(500),
  availability VARCHAR(100),
  sku VARCHAR(120),
  product_code VARCHAR(120),
  product_name VARCHAR(500),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(product_name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(sku, '') || ' ' || coalesce(product_code, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(content, '')), 'B')
  ) STORED,
  indexed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, version_id, generation_id, chunk_id),
  CONSTRAINT lexical_chunk_tenant_item_fkey FOREIGN KEY (tenant_id, knowledge_item_id)
    REFERENCES knowledge_items(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT lexical_chunk_tenant_version_fkey FOREIGN KEY (tenant_id, version_id)
    REFERENCES knowledge_item_versions(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT lexical_chunk_content_check CHECK (length(content) BETWEEN 1 AND 2000000)
);

CREATE INDEX knowledge_lexical_chunks_search_gin ON knowledge_lexical_chunks USING GIN (search_vector);
CREATE INDEX knowledge_lexical_chunks_sku_exact
  ON knowledge_lexical_chunks (tenant_id, lower(sku)) WHERE sku IS NOT NULL;
CREATE INDEX knowledge_lexical_chunks_product_code_exact
  ON knowledge_lexical_chunks (tenant_id, lower(product_code)) WHERE product_code IS NOT NULL;
CREATE INDEX knowledge_lexical_chunks_product_name_exact
  ON knowledge_lexical_chunks (tenant_id, lower(product_name)) WHERE product_name IS NOT NULL;
CREATE INDEX knowledge_lexical_chunks_lifecycle
  ON knowledge_lexical_chunks (tenant_id, generation_id, knowledge_item_id, version_id);
CREATE INDEX knowledge_lexical_chunks_filters
  ON knowledge_lexical_chunks (tenant_id, generation_id, chunk_type, language, category, availability);

ALTER TABLE knowledge_lexical_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_lexical_chunks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_knowledge_lexical_chunks ON knowledge_lexical_chunks FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Backfill every currently eligible indexed revision. The worker replaces these coarse rows
-- with the exact domain chunks on the next idempotent re-index.
INSERT INTO knowledge_lexical_chunks
  (tenant_id, knowledge_item_id, version_id, generation_id, chunk_id, chunk_type, title, content,
   language, category, source, availability, sku, product_code, product_name, metadata, indexed_at)
SELECT i.tenant_id, i.id, v.id, r.generation_id, v.id::text, i.kind, v.title, v.content,
  i.language, v.structured_data->>'category',
  left(COALESCE(v.structured_data->>'source', i.metadata->>'source'), 500),
  v.structured_data->>'availability', v.structured_data->>'sku',
  COALESCE(v.structured_data->>'product_code', v.structured_data->>'code'),
  COALESCE(v.structured_data->>'name', v.title),
  jsonb_build_object('backfilled', true), r.indexed_at
FROM knowledge_indexed_revisions r
JOIN knowledge_items i ON i.tenant_id=r.tenant_id AND i.id=r.knowledge_item_id
JOIN knowledge_item_versions v ON v.tenant_id=r.tenant_id AND v.id=r.version_id
JOIN embedding_index_generations g ON g.id=r.generation_id
WHERE r.deactivated_at IS NULL AND i.status='published' AND i.published_version=v.version
  AND g.status IN ('active','building','draining')
ON CONFLICT DO NOTHING;
