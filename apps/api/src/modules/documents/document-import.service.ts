import crypto from 'node:crypto';
import { withTenantContext, type DocumentChunkCorrectionDto, type DocumentMetadataUpdateDto } from '@ai-saas/shared';
import type { KnowledgeAuditContext } from '../knowledge/knowledge.service.js';

export class DocumentImportService {
  private static async audit(sql: any, tenantId: string, context: KnowledgeAuditContext, action: string, targetId: string, previous: unknown, next: unknown) {
    await sql`INSERT INTO audit_logs (tenant_id,actor_type,actor_id,action,target_type,target_id,previous_state,new_state,ip_address,request_id)
      VALUES (${tenantId},'tenant_user',${context.actorId},${action},'document_import',${targetId},${sql.json(previous)},${sql.json(next)},${context.ipAddress || null},${context.requestId || null})`;
  }

  static async list(tenantId: string, query: { page: number; limit: number; status?: string }) {
    return withTenantContext(tenantId, async (sql) => {
      const offset = (query.page - 1) * query.limit;
      const rows: any[] = await sql`SELECT i.id,i.status,i.source_format,i.parser_version,i.title,i.knowledge_kind,
        i.valid_chunk_count,i.warning_chunk_count,i.excluded_chunk_count,COALESCE(i.created_at,j.created_at) AS created_at,
        COALESCE(i.updated_at,j.created_at) AS updated_at,d.title AS filename,d.file_extension,d.mime_type,d.id AS document_id,
        j.id AS job_id,j.status AS job_status,j.stage AS job_stage,j.progress AS job_progress,j.attempts,j.error_code,j.error_message,
        COUNT(*) OVER() AS total_count FROM document_ingestion_jobs j
        JOIN documents d ON d.id=j.document_id AND d.tenant_id=j.tenant_id
        LEFT JOIN document_imports i ON i.ingestion_job_id=j.id
        WHERE d.import_kind='document' AND (${query.status || null}::varchar IS NULL OR COALESCE(i.status,j.status)=${query.status || null})
        ORDER BY COALESCE(i.updated_at,j.created_at) DESC LIMIT ${query.limit} OFFSET ${offset}`;
      return { imports: rows, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async get(tenantId: string, importId: string, query: { page: number; limit: number; status?: string; heading?: string; search?: string }) {
    return withTenantContext(tenantId, async (sql) => {
      const [item]: any[] = await sql`SELECT i.*,d.title AS filename,d.file_extension,d.mime_type,j.status AS job_status,
        j.stage AS job_stage,j.progress AS job_progress,j.error_code,j.error_message,
        (SELECT COUNT(*)::int FROM document_import_chunks c WHERE c.document_import_id=i.id AND c.review_status='rejected' AND c.review_decision='include') AS blocking_chunk_count
        FROM document_imports i JOIN documents d ON d.id=i.document_id AND d.tenant_id=i.tenant_id
        JOIN document_ingestion_jobs j ON j.id=i.ingestion_job_id AND j.tenant_id=i.tenant_id WHERE i.id=${importId}`;
      if (!item) throw new Error('Document import was not found.');
      const offset = (query.page - 1) * query.limit;
      const rows: any[] = await sql`SELECT id,deterministic_chunk_id,chunk_index,chunk_type,content,corrected_content,page_number,
        block_index,heading_title,parent_heading,hierarchy_path,source_location,parser_metadata,estimated_tokens,warnings,
        review_status,review_decision,resolved_at,COUNT(*) OVER() AS total_count FROM document_import_chunks
        WHERE document_import_id=${importId} AND (${query.status || null}::varchar IS NULL OR review_status=${query.status || null})
        AND (${query.heading || null}::text IS NULL OR heading_title=${query.heading || null})
        AND (${query.search || null}::text IS NULL OR COALESCE(corrected_content,content) ILIKE ${query.search ? `%${query.search}%` : null})
        ORDER BY chunk_index LIMIT ${query.limit} OFFSET ${offset}`;
      const headings = await sql`SELECT heading_title,MIN(chunk_index)::int AS first_chunk FROM document_import_chunks
        WHERE document_import_id=${importId} AND heading_title IS NOT NULL GROUP BY heading_title ORDER BY first_chunk`;
      return { import: item, chunks: rows, headings, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async updateMetadata(tenantId: string, importId: string, dto: DocumentMetadataUpdateDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM document_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Document import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const next = { title: dto.title ?? item.title, knowledge_kind: dto.knowledge_kind ?? item.knowledge_kind,
        language: dto.language ?? item.language, tags: dto.tags ?? item.tags };
      const [updated] = await sql`UPDATE document_imports SET title=${next.title},knowledge_kind=${next.knowledge_kind},
        language=${next.language},tags=${sql.json(next.tags)},updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await this.audit(sql, tenantId, context, 'document.metadata_corrected', importId,
        { title: item.title, knowledge_kind: item.knowledge_kind, language: item.language, tags: item.tags }, next);
      return updated;
    });
  }

  static async correctChunk(tenantId: string, importId: string, chunkId: string, dto: DocumentChunkCorrectionDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM document_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Document import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const [chunk] = await sql`SELECT * FROM document_import_chunks WHERE id=${chunkId} AND document_import_id=${importId}`;
      if (!chunk) throw new Error('Document chunk was not found.');
      const digest = crypto.createHash('sha256').update(dto.content).digest('hex');
      const [updated] = await sql`UPDATE document_import_chunks SET corrected_content=${dto.content},content_sha256=${digest},
        review_status='valid',warnings='[]'::jsonb,resolved_by=${context.actorId},resolved_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
        WHERE id=${chunkId} RETURNING *`;
      await this.refreshCounts(sql, importId);
      await this.audit(sql, tenantId, context, 'document.chunk_corrected', importId, { chunk_id: chunkId }, { chunk_id: chunkId });
      return updated;
    });
  }

  static async decideChunk(tenantId: string, importId: string, chunkId: string, decision: 'include' | 'exclude', context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM document_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Document import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const [chunk] = await sql`SELECT * FROM document_import_chunks WHERE id=${chunkId} AND document_import_id=${importId}`;
      if (!chunk) throw new Error('Document chunk was not found.');
      if (decision === 'include' && chunk.review_status === 'rejected') throw new Error('Rejected chunks must be corrected before inclusion.');
      const [updated] = await sql`UPDATE document_import_chunks SET review_decision=${decision},resolved_by=${context.actorId},
        resolved_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=${chunkId} RETURNING *`;
      await this.refreshCounts(sql, importId);
      await this.audit(sql, tenantId, context, 'document.chunk_decided', importId,
        { chunk_id: chunkId, decision: chunk.review_decision }, { chunk_id: chunkId, decision });
      return updated;
    });
  }

  private static async refreshCounts(sql: any, importId: string) {
    await sql`UPDATE document_imports i SET valid_chunk_count=c.valid,warning_chunk_count=c.warning,excluded_chunk_count=c.excluded,updated_at=CURRENT_TIMESTAMP
      FROM (SELECT COUNT(*) FILTER (WHERE review_status='valid' AND review_decision='include')::int AS valid,
      COUNT(*) FILTER (WHERE review_status='warning' AND review_decision='include')::int AS warning,
      COUNT(*) FILTER (WHERE review_decision='exclude')::int AS excluded FROM document_import_chunks WHERE document_import_id=${importId}) c WHERE i.id=${importId}`;
  }

  static async cancel(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM document_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Document import was not found.');
      if (item.status === 'cancelled') return item;
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be cancelled.');
      const [updated] = await sql`UPDATE document_imports SET status='cancelled',cancelled_by=${context.actorId},cancelled_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await sql`UPDATE document_ingestion_jobs SET status='cancelled',stage='cancelled',completed_at=CURRENT_TIMESTAMP WHERE id=${item.ingestion_job_id}`;
      await sql`UPDATE documents SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=${item.document_id}`;
      await this.audit(sql, tenantId, context, 'document.cancelled', importId, { status: item.status }, { status: 'cancelled' });
      return updated;
    });
  }

  static async retry(tenantId: string, jobId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [job] = await sql`SELECT j.* FROM document_ingestion_jobs j JOIN documents d ON d.id=j.document_id AND d.tenant_id=j.tenant_id
        WHERE j.id=${jobId} AND d.import_kind='document' FOR UPDATE OF j`;
      if (!job) throw new Error('Document ingestion job was not found.');
      if (['queued', 'processing'].includes(job.status)) return job;
      if (job.status !== 'failed') throw new Error('Only failed document jobs can be retried.');
      const [updated] = await sql`UPDATE document_ingestion_jobs SET status='queued',stage='queued',progress=0,attempts=0,
        available_at=CURRENT_TIMESTAMP,error_code=NULL,error_message=NULL,completed_at=NULL,worker_id=NULL,lock_token=NULL WHERE id=${jobId} RETURNING *`;
      await sql`UPDATE documents SET status='ready',updated_at=CURRENT_TIMESTAMP WHERE id=${job.document_id}`;
      await this.audit(sql, tenantId, context, 'document.retried', jobId, { status: job.status }, { status: 'queued' });
      return updated;
    });
  }

  static async cancelJob(tenantId: string, jobId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [job] = await sql`SELECT j.* FROM document_ingestion_jobs j JOIN documents d ON d.id=j.document_id AND d.tenant_id=j.tenant_id
        WHERE j.id=${jobId} AND d.import_kind='document' FOR UPDATE OF j`;
      if (!job) throw new Error('Document ingestion job was not found.');
      if (job.status === 'cancelled') return job;
      if (!['queued', 'processing', 'failed'].includes(job.status)) throw new Error('This document job can no longer be cancelled.');
      const [updated] = await sql`UPDATE document_ingestion_jobs SET status='cancelled',stage='cancelled',completed_at=CURRENT_TIMESTAMP,
        worker_id=NULL,lock_token=NULL,heartbeat_at=CURRENT_TIMESTAMP WHERE id=${jobId} RETURNING *`;
      await sql`UPDATE documents SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=${job.document_id}`;
      await this.audit(sql, tenantId, context, 'document.job_cancelled', jobId, { status: job.status }, { status: 'cancelled' });
      return updated;
    });
  }

  static async confirm(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM document_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Document import was not found.');
      if (item.status === 'confirmed') return { import: item, idempotent: true, created: false, revised: false };
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be confirmed.');
      const [counts] = await sql`SELECT COUNT(*) FILTER (WHERE review_status='rejected' AND review_decision='include')::int AS rejected,
        COUNT(*) FILTER (WHERE review_decision='include')::int AS included FROM document_import_chunks WHERE document_import_id=${importId}`;
      if (Number(counts.rejected) > 0) throw new Error('Correct or exclude all rejected chunks before confirming.');
      if (Number(counts.included) < 1) throw new Error('At least one content chunk must be included.');
      await sql`UPDATE document_imports SET status='confirming',updated_at=CURRENT_TIMESTAMP WHERE id=${importId}`;
      const chunks = await sql`SELECT *,COALESCE(corrected_content,content) AS effective_content FROM document_import_chunks
        WHERE document_import_id=${importId} AND review_decision='include' ORDER BY chunk_index`;
      let lastPath = '';
      const contentParts: string[] = [];
      for (const chunk of chunks) {
        const path = (chunk.hierarchy_path as string[]).join(' > ');
        if (path && path !== lastPath) contentParts.push(`## ${path}`);
        contentParts.push(String(chunk.effective_content));
        lastPath = path;
      }
      const content = contentParts.join('\n\n');
      const structured = { source: { document_id: item.document_id, document_import_id: importId, parser_version: item.parser_version },
        chunks: chunks.map((chunk: any) => ({ chunk_id: chunk.deterministic_chunk_id, chunk_type: chunk.chunk_type,
          page_number: chunk.page_number, block_index: chunk.block_index, heading_title: chunk.heading_title,
          parent_heading: chunk.parent_heading, hierarchy_path: chunk.hierarchy_path, source_location: chunk.source_location,
          parser_metadata: chunk.parser_metadata, estimated_tokens: chunk.estimated_tokens, warnings: chunk.warnings })) };
      const trace = { document_id: item.document_id, document_import_id: importId, parser_version: item.parser_version };
      const [source] = await sql`SELECT * FROM document_knowledge_sources WHERE source_identity=${item.source_identity} FOR UPDATE`;
      let knowledgeItemId: string;
      let created = false;
      let revised = false;
      if (!source) {
        const [knowledge] = await sql`INSERT INTO knowledge_items (tenant_id,kind,title,source_type,source_document_id,status,language,tags,metadata,created_by,updated_by)
          VALUES (${tenantId},${item.knowledge_kind},${item.title},'upload',${item.document_id},'draft',${item.language},${sql.json(item.tags)},${sql.json(trace)},${context.actorId},${context.actorId}) RETURNING *`;
        await sql`INSERT INTO knowledge_item_versions (tenant_id,knowledge_item_id,version,title,content,structured_data,created_by)
          VALUES (${tenantId},${knowledge.id},1,${item.title},${content},${sql.json(structured)},${context.actorId})`;
        await sql`INSERT INTO document_knowledge_sources (tenant_id,document_id,source_identity,knowledge_item_id,last_import_id) VALUES (${tenantId},${item.document_id},${item.source_identity},${knowledge.id},${importId})`;
        knowledgeItemId = knowledge.id; created = true;
      } else {
        knowledgeItemId = source.knowledge_item_id;
        const [knowledge] = await sql`SELECT * FROM knowledge_items WHERE id=${knowledgeItemId} FOR UPDATE`;
        const [latest] = await sql`SELECT title,content,structured_data FROM knowledge_item_versions WHERE knowledge_item_id=${knowledgeItemId} ORDER BY version DESC LIMIT 1`;
        if (latest?.title !== item.title || latest?.content !== content || knowledge.kind !== item.knowledge_kind) {
          const nextVersion = Number(knowledge.current_version) + 1;
          await sql`INSERT INTO knowledge_item_versions (tenant_id,knowledge_item_id,version,title,content,structured_data,created_by)
            VALUES (${tenantId},${knowledgeItemId},${nextVersion},${item.title},${content},${sql.json(structured)},${context.actorId})`;
          await sql`UPDATE knowledge_items SET kind=${item.knowledge_kind},title=${item.title},source_type='upload',source_document_id=${item.document_id},
            status='draft',current_version=${nextVersion},language=${item.language},tags=${sql.json(item.tags)},metadata=${sql.json(trace)},updated_by=${context.actorId},updated_at=CURRENT_TIMESTAMP WHERE id=${knowledgeItemId}`;
          revised = true;
        }
        await sql`UPDATE document_knowledge_sources SET document_id=${item.document_id},last_import_id=${importId},updated_at=CURRENT_TIMESTAMP WHERE id=${source.id}`;
      }
      const [confirmed] = await sql`UPDATE document_imports SET status='confirmed',confirmed_by=${context.actorId},confirmed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await sql`UPDATE document_ingestion_jobs SET status='completed',stage='completed',progress=100,completed_at=CURRENT_TIMESTAMP WHERE id=${item.ingestion_job_id}`;
      await sql`UPDATE documents SET status='indexed',chunk_count=${chunks.length},updated_at=CURRENT_TIMESTAMP WHERE id=${item.document_id}`;
      await this.audit(sql, tenantId, context, 'document.confirmed', importId, { status: item.status }, { status: 'confirmed', knowledge_item_id: knowledgeItemId, created, revised });
      return { import: confirmed, knowledge_item_id: knowledgeItemId, created, revised, idempotent: false };
    });
  }
}
