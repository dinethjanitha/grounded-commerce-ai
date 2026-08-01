-- MODULE 3.1: versioned tenant knowledge lifecycle

CREATE TABLE IF NOT EXISTS knowledge_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind VARCHAR(30) NOT NULL,
    title VARCHAR(255) NOT NULL,
    source_type VARCHAR(30) NOT NULL DEFAULT 'manual',
    source_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    language VARCHAR(16) NOT NULL DEFAULT 'en',
    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    current_version INTEGER NOT NULL DEFAULT 1,
    published_version INTEGER,
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT knowledge_items_kind_check CHECK (kind IN ('product', 'faq', 'policy', 'article')),
    CONSTRAINT knowledge_items_source_type_check CHECK (source_type IN ('manual', 'upload', 'connector')),
    CONSTRAINT knowledge_items_status_check CHECK (status IN ('draft', 'published', 'archived')),
    CONSTRAINT knowledge_items_version_check CHECK (current_version > 0 AND (published_version IS NULL OR published_version > 0))
);
CREATE INDEX IF NOT EXISTS idx_knowledge_items_tenant_status
    ON knowledge_items (tenant_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_items_tenant_kind
    ON knowledge_items (tenant_id, kind, updated_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_item_versions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    knowledge_item_id UUID NOT NULL REFERENCES knowledge_items(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    structured_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (knowledge_item_id, version)
);
CREATE INDEX IF NOT EXISTS idx_knowledge_versions_item
    ON knowledge_item_versions (tenant_id, knowledge_item_id, version DESC);

CREATE TABLE IF NOT EXISTS knowledge_jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    knowledge_item_id UUID REFERENCES knowledge_items(id) ON DELETE SET NULL,
    version_id UUID REFERENCES knowledge_item_versions(id) ON DELETE SET NULL,
    job_type VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued',
    stage VARCHAR(40) NOT NULL DEFAULT 'queued',
    progress SMALLINT NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    error_code VARCHAR(80),
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT knowledge_jobs_type_check CHECK (job_type IN ('index', 'delete')),
    CONSTRAINT knowledge_jobs_status_check CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
    CONSTRAINT knowledge_jobs_progress_check CHECK (progress BETWEEN 0 AND 100)
);
CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_tenant_created
    ON knowledge_jobs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_queue
    ON knowledge_jobs (status, created_at) WHERE status IN ('queued', 'processing');

ALTER TABLE knowledge_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_items FORCE ROW LEVEL SECURITY;
ALTER TABLE knowledge_item_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_item_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE knowledge_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_knowledge_items ON knowledge_items;
CREATE POLICY tenant_isolation_knowledge_items ON knowledge_items FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS tenant_isolation_knowledge_versions ON knowledge_item_versions;
CREATE POLICY tenant_isolation_knowledge_versions ON knowledge_item_versions FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS tenant_isolation_knowledge_jobs ON knowledge_jobs;
CREATE POLICY tenant_isolation_knowledge_jobs ON knowledge_jobs FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP TRIGGER IF EXISTS knowledge_versions_append_only ON knowledge_item_versions;
CREATE TRIGGER knowledge_versions_append_only
    BEFORE UPDATE OR DELETE ON knowledge_item_versions
    FOR EACH ROW EXECUTE FUNCTION prevent_security_record_mutation();
