import {
  CreateKnowledgeItemDto, KnowledgeListQuery, UpdateKnowledgeItemDto, withTenantContext,
} from '@ai-saas/shared';

export interface KnowledgeAuditContext {
  actorId: string;
  ipAddress?: string;
  requestId?: string;
}

export class KnowledgeService {
  private static async audit(sql: any, tenantId: string, context: KnowledgeAuditContext, action: string, itemId: string, previous: unknown, next: unknown) {
    await sql`
      INSERT INTO audit_logs
        (tenant_id, actor_type, actor_id, action, target_type, target_id, previous_state, new_state, ip_address, request_id)
      VALUES (${tenantId}, 'tenant_user', ${context.actorId}, ${action}, 'knowledge_item', ${itemId},
        ${sql.json(previous)}, ${sql.json(next)}, ${context.ipAddress || null}, ${context.requestId || null})
    `;
  }

  static async list(tenantId: string, query: KnowledgeListQuery) {
    const offset = (query.page - 1) * query.limit;
    return withTenantContext(tenantId, async (sql) => {
      const rows: any[] = await sql`
        SELECT i.id, i.tenant_id, i.kind, i.source_type, i.language, i.status,
          i.current_version, i.published_version, i.tags, i.metadata,
          i.created_at, i.updated_at, i.published_at,
          v.title, LEFT(v.content, 240) AS content_preview,
          job.status AS job_status, job.stage AS job_stage, job.progress AS job_progress,
          COUNT(*) OVER() AS total_count
        FROM knowledge_items i
        JOIN knowledge_item_versions v
          ON v.knowledge_item_id = i.id AND v.version = i.current_version
        LEFT JOIN LATERAL (
          SELECT status, stage, progress FROM knowledge_jobs
          WHERE knowledge_item_id = i.id ORDER BY created_at DESC LIMIT 1
        ) job ON TRUE
        WHERE (${query.search} = '' OR v.title ILIKE ${`%${query.search}%`} OR v.content ILIKE ${`%${query.search}%`})
          AND (${query.kind || null}::VARCHAR IS NULL OR i.kind = ${query.kind || null})
          AND (${query.status || null}::VARCHAR IS NULL OR i.status = ${query.status || null})
        ORDER BY i.updated_at DESC
        LIMIT ${query.limit} OFFSET ${offset}
      `;
      return {
        items: rows,
        page: query.page,
        limit: query.limit,
        total: Number(rows[0]?.total_count || 0),
      };
    });
  }

  static async get(tenantId: string, itemId: string) {
    return withTenantContext(tenantId, async (sql) => {
      const items = await sql`
        SELECT id, tenant_id, kind, source_type, source_document_id, language, status,
          current_version, published_version, tags, metadata, created_by, updated_by,
          created_at, updated_at, published_at
        FROM knowledge_items WHERE id = ${itemId}
      `;
      if (!items.length) throw new Error('Knowledge item was not found.');
      const versions = await sql`
        SELECT id, version, title, content, structured_data, created_by, created_at
        FROM knowledge_item_versions WHERE knowledge_item_id = ${itemId}
        ORDER BY version DESC
      `;
      const jobs = await sql`
        SELECT id, version_id, job_type, status, stage, progress, attempts, error_code, error_message,
          created_at, started_at, completed_at
        FROM knowledge_jobs WHERE knowledge_item_id = ${itemId}
        ORDER BY created_at DESC LIMIT 20
      `;
      return { item: items[0], versions, jobs };
    });
  }

  static async create(tenantId: string, dto: CreateKnowledgeItemDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const items = await sql`
        INSERT INTO knowledge_items (tenant_id, kind, title, language, tags, metadata, created_by, updated_by)
        VALUES (${tenantId}, ${dto.kind}, ${dto.title}, ${dto.language}, ${sql.json(dto.tags)}, ${sql.json({})}, ${context.actorId}, ${context.actorId})
        RETURNING id, tenant_id, kind, source_type, language, status, current_version, published_version,
          tags, metadata, created_by, updated_by, created_at, updated_at, published_at
      `;
      const item = items[0];
      await sql`
        INSERT INTO knowledge_item_versions (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
        VALUES (${tenantId}, ${item.id}, 1, ${dto.title}, ${dto.content}, ${sql.json(dto.structured_data)}, ${context.actorId})
      `;
      await this.audit(sql, tenantId, context, 'knowledge.created', item.id, null, { ...item, title: dto.title });
      return { ...item, title: dto.title };
    });
  }

  static async update(tenantId: string, itemId: string, dto: UpdateKnowledgeItemDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const items = await sql`
        SELECT * FROM knowledge_items WHERE id = ${itemId} FOR UPDATE
      `;
      if (!items.length) throw new Error('Knowledge item was not found.');
      if (items[0].status === 'archived') throw new Error('Archived knowledge must be restored before editing.');
      const currentRows = await sql`
        SELECT title, content, structured_data FROM knowledge_item_versions
        WHERE knowledge_item_id = ${itemId} AND version = ${items[0].current_version}
      `;
      const current = currentRows[0];
      const nextVersion = Number(items[0].current_version) + 1;
      const nextTitle = dto.title ?? current.title;
      const nextContent = dto.content ?? current.content;
      const nextStructuredData = dto.structured_data ?? current.structured_data;
      const updated = await sql`
        INSERT INTO knowledge_item_versions
          (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
        VALUES (${tenantId}, ${itemId}, ${nextVersion}, ${nextTitle}, ${nextContent}, ${sql.json(nextStructuredData)}, ${context.actorId})
        RETURNING id, version, title, content, structured_data, created_by, created_at
      `;
      const itemsAfter = await sql`
        UPDATE knowledge_items SET current_version = ${nextVersion}, status = 'draft',
          kind = COALESCE(${dto.kind ?? null}, kind),
          tags = COALESCE(${dto.tags ? sql.json(dto.tags) : null}, tags),
          language = COALESCE(${dto.language ?? null}, language), updated_by = ${context.actorId}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${itemId}
        RETURNING id, tenant_id, kind, source_type, language, status, current_version, published_version,
          tags, metadata, created_by, updated_by, created_at, updated_at, published_at
      `;
      await this.audit(sql, tenantId, context, 'knowledge.updated', itemId, { version: items[0].current_version, status: items[0].status }, { version: updated[0].version, status: 'draft' });
      return { item: itemsAfter[0], version: updated[0] };
    });
  }

  static async publish(tenantId: string, itemId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const items = await sql`SELECT * FROM knowledge_items WHERE id = ${itemId} FOR UPDATE`;
      if (!items.length) throw new Error('Knowledge item was not found.');
      if (items[0].status === 'archived') throw new Error('Archived knowledge cannot be published.');
      if (items[0].status === 'published' && Number(items[0].published_version) === Number(items[0].current_version)) throw new Error('Knowledge is already published.');
      const updated = await sql`
        UPDATE knowledge_items SET status = 'published', published_version = current_version,
          published_at = CURRENT_TIMESTAMP, updated_by = ${context.actorId}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${itemId}
        RETURNING id, tenant_id, kind, source_type, language, status, current_version, published_version,
          tags, metadata, created_by, updated_by, created_at, updated_at, published_at
      `;
      await sql`
        INSERT INTO knowledge_jobs (tenant_id, knowledge_item_id, version_id, job_type)
        SELECT ${tenantId}, ${itemId}, id, 'index' FROM knowledge_item_versions
        WHERE knowledge_item_id = ${itemId} AND version = ${updated[0].published_version}
      `;
      await this.audit(sql, tenantId, context, 'knowledge.published', itemId, { status: items[0].status, published_version: items[0].published_version }, updated[0]);
      return updated[0];
    });
  }

  static async archive(tenantId: string, itemId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const items = await sql`SELECT * FROM knowledge_items WHERE id = ${itemId} FOR UPDATE`;
      if (!items.length) throw new Error('Knowledge item was not found.');
      if (items[0].status === 'archived') throw new Error('Knowledge is already archived.');
      const updated = await sql`
        UPDATE knowledge_items SET status = 'archived', updated_by = ${context.actorId}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${itemId}
        RETURNING id, tenant_id, kind, source_type, language, status, current_version, published_version,
          tags, metadata, created_by, updated_by, created_at, updated_at, published_at
      `;
      await sql`
        INSERT INTO knowledge_jobs (tenant_id, knowledge_item_id, job_type)
        VALUES (${tenantId}, ${itemId}, 'delete')
      `;
      await this.audit(sql, tenantId, context, 'knowledge.archived', itemId, items[0], updated[0]);
      return updated[0];
    });
  }
}
