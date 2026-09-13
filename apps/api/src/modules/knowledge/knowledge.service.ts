import {
  CreateKnowledgeItemDto, KnowledgeListQuery, UpdateKnowledgeItemDto, withTenantContext,
} from '@ai-saas/shared';
import { parseProductContent } from './product-content-parser.js';

export interface KnowledgeAuditContext {
  actorId: string;
  ipAddress?: string;
  requestId?: string;
}

type BulkPublishItemResult = {
  item_id: string;
  status: 'published' | 'already_published' | 'failed';
  error?: 'NOT_FOUND' | 'ARCHIVED';
};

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
      const structuredData = dto.kind === 'product'
        ? parseProductContent(dto.content, dto.title, dto.structured_data || {})
        : (dto.structured_data || {});
      const items = await sql`
        INSERT INTO knowledge_items (tenant_id, kind, title, language, tags, metadata, created_by, updated_by)
        VALUES (${tenantId}, ${dto.kind}, ${dto.title}, ${dto.language}, ${sql.json(dto.tags)}, ${sql.json({})}, ${context.actorId}, ${context.actorId})
        RETURNING id, tenant_id, kind, source_type, language, status, current_version, published_version,
          tags, metadata, created_by, updated_by, created_at, updated_at, published_at
      `;
      const item = items[0];
      await sql`
        INSERT INTO knowledge_item_versions (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
        VALUES (${tenantId}, ${item.id}, 1, ${dto.title}, ${dto.content}, ${sql.json(structuredData)}, ${context.actorId})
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
      const effectiveKind = dto.kind ?? items[0].kind;
      let nextStructuredData = dto.structured_data ?? current.structured_data ?? {};
      if (effectiveKind === 'product') {
        nextStructuredData = parseProductContent(nextContent, nextTitle, nextStructuredData);
      }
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
      const [item] = await sql`SELECT * FROM knowledge_items WHERE id=${itemId} FOR UPDATE`;
      if (!item) throw new Error('Knowledge item was not found.');
      if (item.status === 'archived') throw new Error('Archived knowledge cannot be published.');
      return (await this.publishLockedItem(sql,tenantId,item,context)).item;
    });
  }

  private static async publishLockedItem(sql: any, tenantId: string, item: any, context: KnowledgeAuditContext) {
    if (item.status === 'published' && Number(item.published_version) === Number(item.current_version)) {
      return { item,status: 'already_published' as const };
    }
    const [updated] = await sql`
      UPDATE knowledge_items SET status='published',published_version=current_version,published_at=CURRENT_TIMESTAMP,
        updated_by=${context.actorId},updated_at=CURRENT_TIMESTAMP WHERE id=${item.id}
      RETURNING id,tenant_id,kind,source_type,language,status,current_version,published_version,tags,metadata,
        created_by,updated_by,created_at,updated_at,published_at
    `;
    await sql`
      INSERT INTO knowledge_jobs (tenant_id,knowledge_item_id,version_id,job_type,generation_id,configuration_checksum)
      SELECT ${tenantId},${item.id},v.id,'index',g.id,g.configuration_checksum
      FROM knowledge_item_versions v CROSS JOIN LATERAL (
        SELECT id,configuration_checksum FROM embedding_index_generations WHERE status IN ('building','active')
        ORDER BY CASE status WHEN 'building' THEN 0 ELSE 1 END,created_at DESC LIMIT 1
      ) g WHERE v.knowledge_item_id=${item.id} AND v.version=${updated.published_version}
      ON CONFLICT DO NOTHING
    `;
    await sql`
      INSERT INTO knowledge_jobs (tenant_id,knowledge_item_id,version_id,job_type)
      SELECT ${tenantId},${item.id},v.id,'index' FROM knowledge_item_versions v
      WHERE v.knowledge_item_id=${item.id} AND v.version=${updated.published_version}
        AND NOT EXISTS (SELECT 1 FROM embedding_index_generations WHERE status IN ('building','active'))
      ON CONFLICT DO NOTHING
    `;
    await this.audit(sql,tenantId,context,'knowledge.published',item.id,
      { status: item.status,published_version: item.published_version },updated);
    return { item: updated,status: 'published' as const };
  }

  private static async bulkPublishWithSql(sql: any, tenantId: string, itemIds: string[], context: KnowledgeAuditContext) {
    const items: any[] = await sql`SELECT * FROM knowledge_items WHERE id=ANY(${itemIds}::uuid[]) ORDER BY id FOR UPDATE`;
    const byId = new Map(items.map((item) => [String(item.id),item]));
    const results: BulkPublishItemResult[] = [];
    for (const itemId of itemIds) {
      const item = byId.get(itemId);
      if (!item) { results.push({ item_id: itemId,status: 'failed',error: 'NOT_FOUND' }); continue; }
      if (item.status === 'archived') { results.push({ item_id: itemId,status: 'failed',error: 'ARCHIVED' }); continue; }
      const published = await this.publishLockedItem(sql,tenantId,item,context);
      results.push({ item_id: itemId,status: published.status });
    }
    return {
      requested: itemIds.length,
      published: results.filter((item) => item.status === 'published').length,
      already_published: results.filter((item) => item.status === 'already_published').length,
      failed: results.filter((item) => item.status === 'failed').length,
      results,
    };
  }

  static async bulkPublish(tenantId: string, itemIds: string[], context: KnowledgeAuditContext) {
    return withTenantContext(tenantId,(sql: any) => this.bulkPublishWithSql(sql,tenantId,itemIds,context));
  }

  static async publishFaqImport(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId,async (sql: any) => {
      const [faqImport] = await sql`SELECT id,status FROM faq_imports WHERE id=${importId}`;
      if (!faqImport) throw new Error('FAQ import was not found.');
      if (faqImport.status !== 'confirmed') throw new Error('Confirm the FAQ import before publishing it.');
      const rows: any[] = await sql`SELECT knowledge_item_id FROM faq_sources WHERE last_import_id=${importId} ORDER BY last_source_pair_number`;
      const itemIds = rows.map((row) => String(row.knowledge_item_id));
      if (itemIds.length > 100) throw new Error('This FAQ import has more than 100 items. Publish it in selected batches from the knowledge library.');
      if (!itemIds.length) return { requested: 0,published: 0,already_published: 0,failed: 0,results: [] };
      return this.bulkPublishWithSql(sql,tenantId,itemIds,context);
    });
  }

  static async archive(tenantId: string, itemId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const items = await sql`SELECT * FROM knowledge_items WHERE id = ${itemId} FOR UPDATE`;
      if (!items.length) throw new Error('Knowledge item was not found.');
      if (items[0].status === 'archived') return items[0];
      const updated = await sql`
        UPDATE knowledge_items SET status = 'archived', updated_by = ${context.actorId}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${itemId}
        RETURNING id, tenant_id, kind, source_type, language, status, current_version, published_version,
          tags, metadata, created_by, updated_by, created_at, updated_at, published_at
      `;
      await sql`
        INSERT INTO knowledge_jobs (tenant_id, knowledge_item_id, job_type)
        VALUES (${tenantId}, ${itemId}, 'delete') ON CONFLICT DO NOTHING
      `;
      await this.audit(sql, tenantId, context, 'knowledge.archived', itemId, items[0], updated[0]);
      return updated[0];
    });
  }

  static async indexStatus(tenantId: string) {
    return withTenantContext(tenantId, async (sql) => {
      const [configuration] = await sql`
        SELECT id,logical_name,generation,provider,model,dimension,distance_metric,
          document_input_mode,query_input_mode,status,created_at,activated_at,draining_at
        FROM embedding_index_generations
        WHERE logical_name='tenant_knowledge' AND status IN ('building','active')
        ORDER BY CASE status WHEN 'building' THEN 0 ELSE 1 END,created_at DESC LIMIT 1
      `;
      const generationId = configuration?.id ?? null;
      const jobs = await sql`
        SELECT j.id,j.knowledge_item_id,j.version_id,j.job_type,j.status,j.stage,j.progress,j.attempts,j.max_attempts,
          j.expected_point_count,j.actual_point_count,j.retryable,j.error_code,j.error_message,j.next_retry_at,
          j.created_at,j.started_at,j.completed_at,i.title,i.kind
        FROM knowledge_jobs j LEFT JOIN knowledge_items i ON i.id=j.knowledge_item_id AND i.tenant_id=j.tenant_id
        WHERE j.job_type='index'
          AND ((${generationId}::uuid IS NOT NULL AND j.generation_id=${generationId}::uuid)
            OR (${generationId}::uuid IS NULL AND j.generation_id IS NULL))
        ORDER BY j.created_at DESC LIMIT 50
      `;
      const [summary] = await sql`
        SELECT count(*) FILTER (WHERE status='completed')::int AS indexed,
          count(*) FILTER (WHERE status IN ('queued','processing'))::int AS pending,
          count(*) FILTER (WHERE status='failed')::int AS failed
        FROM knowledge_jobs WHERE job_type='index'
          AND ((${generationId}::uuid IS NOT NULL AND generation_id=${generationId}::uuid)
            OR (${generationId}::uuid IS NULL AND generation_id IS NULL))
      `;
      const safeConfiguration = configuration ? {
        logical_name: configuration.logical_name,
        generation: configuration.generation,
        provider: configuration.provider,
        model: configuration.model,
        dimension: configuration.dimension,
        distance_metric: configuration.distance_metric,
        document_input_mode: configuration.document_input_mode,
        query_input_mode: configuration.query_input_mode,
        status: configuration.status,
        created_at: configuration.created_at,
        activated_at: configuration.activated_at,
        draining_at: configuration.draining_at,
      } : null;
      return { configuration: safeConfiguration, summary, jobs };
    });
  }

  static async retryIndexJob(tenantId: string, jobId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [job] = await sql`SELECT * FROM knowledge_jobs WHERE id=${jobId} FOR UPDATE`;
      if (!job) throw new Error('Index job was not found.');
      if (job.status !== 'failed') throw new Error('Only failed index jobs can be retried.');
      const [updated] = await sql`UPDATE knowledge_jobs SET status='queued',stage='queued',progress=0,attempts=0,
        available_at=CURRENT_TIMESTAMP,next_retry_at=NULL,retryable=NULL,error_code=NULL,error_message=NULL,
        completed_at=NULL,lease_owner=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=${jobId} RETURNING *`;
      await this.audit(sql,tenantId,context,'knowledge.index_retry_requested',job.knowledge_item_id,
        { job_id: jobId,status: job.status },{ job_id: jobId,status: 'queued' });
      return updated;
    });
  }

  static async requestReindex(tenantId: string, itemId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM knowledge_items WHERE id=${itemId} FOR UPDATE`;
      if (!item || item.status !== 'published' || !item.published_version) throw new Error('Only published knowledge can be re-indexed.');
      const [version] = await sql`SELECT id FROM knowledge_item_versions WHERE knowledge_item_id=${itemId} AND version=${item.published_version}`;
      const [generation] = await sql`SELECT id,configuration_checksum FROM embedding_index_generations WHERE status IN ('building','active') ORDER BY CASE status WHEN 'building' THEN 0 ELSE 1 END,created_at DESC LIMIT 1`;
      if (!generation) throw new Error('The embedding index configuration has not been initialized.');
      const [existing] = await sql`SELECT * FROM knowledge_jobs WHERE tenant_id=${tenantId} AND version_id=${version.id} AND generation_id=${generation.id} AND job_type='index'`;
      let job = existing;
      if (existing && existing.status === 'failed') {
        [job] = await sql`UPDATE knowledge_jobs SET status='queued',stage='queued',progress=0,attempts=0,available_at=CURRENT_TIMESTAMP,
          error_code=NULL,error_message=NULL,retryable=NULL,completed_at=NULL WHERE id=${existing.id} RETURNING *`;
      } else if (!existing) {
        [job] = await sql`INSERT INTO knowledge_jobs (tenant_id,knowledge_item_id,version_id,job_type,generation_id,configuration_checksum)
          VALUES (${tenantId},${itemId},${version.id},'index',${generation.id},${generation.configuration_checksum}) RETURNING *`;
      }
      await this.audit(sql,tenantId,context,'knowledge.reindex_requested',itemId,null,{ job_id: job.id,generation_id: generation.id });
      return job;
    });
  }
}
