import crypto from 'node:crypto';
import { withTenantContext, type FaqCorrectionDto, type FaqMappingUpdateDto } from '@ai-saas/shared';
import type { KnowledgeAuditContext } from '../knowledge/knowledge.service.js';

const faqFields = new Set(['question', 'answer', 'category', 'tags']);
const formulaPrefix = /^[\s]*[=+\-@\t\r]/;
const NEAR_DUPLICATE_THRESHOLD = 0.7;

function safeValue(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value);
  return formulaPrefix.test(text) ? `'${text}` : text;
}

function normalizeTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => String(entry).trim()).filter(Boolean);
  const text = String(value ?? '').trim();
  if (!text) return [];
  return text.split(/[,;]/).map((entry) => entry.trim()).filter(Boolean);
}

function questionKey(question: string) {
  return question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(key: string) {
  return new Set(key.split(' ').filter(Boolean));
}

function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function validate(source: Record<string, unknown>, mapping: Record<string, string>, corrections: Record<string, unknown> = {}) {
  const normalized: Record<string, unknown> = Object.keys(mapping).length
    ? Object.fromEntries(Object.entries(mapping).map(([header, field]) => [field, String(source[header] ?? '').trim()]))
    : Object.fromEntries([...faqFields].map((field) => [field, source[field] ?? '']));
  Object.assign(normalized, corrections);
  const question = String(normalized.question ?? '').trim();
  const answer = String(normalized.answer ?? '').trim();
  const category = String(normalized.category ?? '').trim();
  normalized.question = question;
  normalized.answer = answer;
  normalized.category = category;
  normalized.tags = normalizeTags(normalized.tags);
  const errors: Array<{ field: string; code: string; message: string }> = [];
  if (!question) errors.push({ field: 'question', code: 'QUESTION_REQUIRED', message: 'A question is required.' });
  if (question.length > 2_000) errors.push({ field: 'question', code: 'QUESTION_TOO_LONG', message: 'Question exceeds 2000 characters.' });
  if (!answer) errors.push({ field: 'answer', code: 'ANSWER_REQUIRED', message: 'An answer is required.' });
  if (answer.length > 20_000) errors.push({ field: 'answer', code: 'ANSWER_TOO_LONG', message: 'Answer exceeds 20000 characters.' });
  if (category.length > 100) errors.push({ field: 'category', code: 'CATEGORY_TOO_LONG', message: 'Category exceeds 100 characters.' });
  const safePreview = Object.fromEntries(
    Object.entries(normalized).map(([key, value]) => [key, Array.isArray(value) ? value.map(safeValue) : safeValue(value)])
  );
  return { normalized, errors, safePreview };
}

function sourceIdentity(values: Record<string, unknown>) {
  const key = questionKey(String(values.question ?? ''));
  return crypto.createHash('sha256').update(`question:${key}`).digest('hex').slice(0, 48);
}

function faqContent(values: Record<string, unknown>) {
  return `Question: ${values.question}\nAnswer: ${values.answer}`;
}

async function recomputeDuplicates(sql: any, importId: string) {
  const pairs: any[] = await sql`SELECT id, source_pair_number, normalized_data, errors FROM faq_import_pairs WHERE faq_import_id=${importId} ORDER BY source_pair_number`;
  const keyOf = (pair: any) => questionKey(String(pair.normalized_data?.question ?? ''));
  const duplicateOf = new Map<number, number>();
  const conflictWith = new Map<number, number>();
  const warningsByPair = new Map<number, Set<string>>();
  for (const pair of pairs) warningsByPair.set(pair.source_pair_number, new Set());

  const byKey = new Map<string, any[]>();
  for (const pair of pairs) {
    const key = keyOf(pair);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(pair);
  }
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    const [first, ...rest] = group;
    for (const other of rest) {
      const sameAnswer = String(first.normalized_data?.answer ?? '').trim().toLowerCase()
        === String(other.normalized_data?.answer ?? '').trim().toLowerCase();
      if (sameAnswer) {
        if (!duplicateOf.has(other.source_pair_number)) duplicateOf.set(other.source_pair_number, first.source_pair_number);
        warningsByPair.get(other.source_pair_number)!.add('DUPLICATE_QUESTION');
      } else {
        conflictWith.set(other.source_pair_number, first.source_pair_number);
        conflictWith.set(first.source_pair_number, other.source_pair_number);
        warningsByPair.get(other.source_pair_number)!.add('CONFLICTING_ANSWER');
        warningsByPair.get(first.source_pair_number)!.add('CONFLICTING_ANSWER');
      }
    }
  }

  const buckets = new Map<string, any[]>();
  for (const pair of pairs) {
    const key = keyOf(pair);
    if (!key) continue;
    const firstWord = key.split(' ')[0];
    if (!buckets.has(firstWord)) buckets.set(firstWord, []);
    buckets.get(firstWord)!.push(pair);
  }
  for (const bucket of buckets.values()) {
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        const a = bucket[i];
        const b = bucket[j];
        if (keyOf(a) === keyOf(b)) continue;
        const similarity = jaccard(tokenSet(keyOf(a)), tokenSet(keyOf(b)));
        if (similarity >= NEAR_DUPLICATE_THRESHOLD) {
          if (!duplicateOf.has(b.source_pair_number) && !conflictWith.has(b.source_pair_number)) {
            duplicateOf.set(b.source_pair_number, a.source_pair_number);
          }
          warningsByPair.get(b.source_pair_number)!.add('NEAR_DUPLICATE_QUESTION');
        }
      }
    }
  }

  for (const pair of pairs) {
    const warnings = [...(warningsByPair.get(pair.source_pair_number) ?? [])];
    const status = (pair.errors?.length ?? 0) > 0 ? 'rejected' : warnings.length ? 'warning' : 'valid';
    await sql`UPDATE faq_import_pairs SET duplicate_of=${duplicateOf.get(pair.source_pair_number) ?? null},
      conflict_with=${conflictWith.get(pair.source_pair_number) ?? null}, warnings=${sql.json(warnings)},
      validation_status=${status}, updated_at=CURRENT_TIMESTAMP WHERE id=${pair.id}`;
  }
}

export class FaqService {
  private static async audit(sql: any, tenantId: string, context: KnowledgeAuditContext, action: string, importId: string, previous: unknown, next: unknown) {
    await sql`INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, target_type, target_id, previous_state, new_state, ip_address, request_id)
      VALUES (${tenantId},'tenant_user',${context.actorId},${action},'faq_import',${importId},${sql.json(previous)},${sql.json(next)},${context.ipAddress || null},${context.requestId || null})`;
  }

  static async list(tenantId: string, query: { page: number; limit: number; status?: string }) {
    return withTenantContext(tenantId, async (sql) => {
      const offset = (query.page - 1) * query.limit;
      const rows: any[] = await sql`SELECT i.id, i.status, i.source_format, i.valid_pair_count, i.warning_pair_count,
        i.invalid_pair_count, COALESCE(i.created_at,j.created_at) AS created_at, COALESCE(i.updated_at,j.created_at) AS updated_at,
        i.confirmed_at, i.cancelled_at, d.title AS filename, j.id AS job_id, j.status AS job_status, j.stage AS job_stage,
        j.progress AS job_progress, j.error_code, j.error_message, COUNT(*) OVER() AS total_count FROM document_ingestion_jobs j
        JOIN documents d ON d.id=j.document_id AND d.tenant_id=j.tenant_id
        LEFT JOIN faq_imports i ON i.ingestion_job_id=j.id
        WHERE d.import_kind='faq' AND (${query.status || null}::varchar IS NULL OR COALESCE(i.status,j.status)=${query.status || null})
        ORDER BY COALESCE(i.updated_at,j.created_at) DESC LIMIT ${query.limit} OFFSET ${offset}`;
      return { imports: rows, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async get(tenantId: string, importId: string, query: { page: number; limit: number; status?: string; flag?: string; search?: string }) {
    return withTenantContext(tenantId, async (sql) => {
      const [item]: any[] = await sql`SELECT i.*, d.title AS filename, j.status AS job_status, j.stage AS job_stage, j.progress AS job_progress,
        (SELECT COUNT(*)::int FROM faq_import_pairs p WHERE p.faq_import_id=i.id AND p.validation_status='rejected' AND p.review_decision <> 'exclude') AS blocking_pair_count,
        (SELECT COUNT(*)::int FROM faq_import_pairs p WHERE p.faq_import_id=i.id AND (p.duplicate_of IS NOT NULL OR p.conflict_with IS NOT NULL) AND p.review_decision='pending') AS unresolved_flag_count,
        j.error_code, j.error_message FROM faq_imports i JOIN documents d ON d.id=i.document_id
        JOIN document_ingestion_jobs j ON j.id=i.ingestion_job_id WHERE i.id=${importId}`;
      if (!item) throw new Error('FAQ import was not found.');
      const offset = (query.page - 1) * query.limit;
      const rows: any[] = await sql`SELECT id, source_pair_number, source_identity, safe_preview, corrections,
        validation_status, errors, warnings, duplicate_of, conflict_with, review_decision, confidence, resolved_at, COUNT(*) OVER() AS total_count FROM faq_import_pairs
        WHERE faq_import_id=${importId} AND (${query.status || null}::varchar IS NULL OR validation_status=${query.status || null})
        AND (${query.flag || null}::varchar IS NULL OR (${query.flag || null}='duplicate' AND duplicate_of IS NOT NULL) OR (${query.flag || null}='conflict' AND conflict_with IS NOT NULL))
        AND (${query.search || null}::text IS NULL OR safe_preview->>'question' ILIKE ${query.search ? `%${query.search}%` : null})
        ORDER BY source_pair_number LIMIT ${query.limit} OFFSET ${offset}`;
      return { import: item, pairs: rows, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async updateMapping(tenantId: string, importId: string, dto: FaqMappingUpdateDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM faq_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('FAQ import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const headers = new Set<string>(item.headers);
      const mapping: Record<string, string> = {};
      for (const [header, field] of Object.entries(dto.column_mapping)) if (field) mapping[header] = field;
      if (Object.keys(mapping).some((header) => !headers.has(header)) || Object.values(mapping).some((field) => !faqFields.has(field))) {
        throw new Error('The mapping contains an unknown column or FAQ field.');
      }
      await this.revalidatePairs(sql, importId, mapping);
      await recomputeDuplicates(sql, importId);
      await this.refreshCounts(sql, importId);
      await sql`UPDATE faq_imports SET column_mapping=${sql.json(mapping)}, mapping_confidence=${sql.json(Object.fromEntries(Object.keys(mapping).map((key) => [key, 1])))},
        unmapped_columns=${sql.json([...headers].filter((header) => !mapping[header]))}, ambiguous_columns='[]'::jsonb, updated_at=CURRENT_TIMESTAMP WHERE id=${importId}`;
      await this.audit(sql, tenantId, context, 'faq.mapping_changed', importId, item.column_mapping, mapping);
      return (await sql`SELECT * FROM faq_imports WHERE id=${importId}`)[0];
    });
  }

  static async correctPair(tenantId: string, importId: string, pairId: string, dto: FaqCorrectionDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM faq_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('FAQ import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const [pair] = await sql`SELECT * FROM faq_import_pairs WHERE id=${pairId} AND faq_import_id=${importId}`;
      if (!pair) throw new Error('FAQ pair was not found.');
      const corrections = { ...pair.corrections, ...dto.values };
      const checked = validate(pair.source_data, item.column_mapping, corrections);
      await sql`UPDATE faq_import_pairs SET corrections=${sql.json(corrections)}, normalized_data=${sql.json(checked.normalized)}, safe_preview=${sql.json(checked.safePreview)},
        source_identity=${sourceIdentity(checked.normalized)}, errors=${sql.json(checked.errors)}, updated_at=CURRENT_TIMESTAMP WHERE id=${pairId}`;
      await recomputeDuplicates(sql, importId);
      await this.refreshCounts(sql, importId);
      await this.audit(sql, tenantId, context, 'faq.pair_corrected', importId, { pair_id: pairId, corrections: pair.corrections }, { pair_id: pairId, corrections });
      return (await sql`SELECT id, source_pair_number, safe_preview, corrections, validation_status, errors, warnings, duplicate_of, conflict_with FROM faq_import_pairs WHERE id=${pairId}`)[0];
    });
  }

  static async decidePair(tenantId: string, importId: string, pairId: string, decision: 'include' | 'exclude', context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM faq_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('FAQ import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const [pair] = await sql`SELECT * FROM faq_import_pairs WHERE id=${pairId} AND faq_import_id=${importId}`;
      if (!pair) throw new Error('FAQ pair was not found.');
      if (decision === 'include' && (pair.errors?.length ?? 0) > 0) throw new Error('Rejected pairs must be corrected before inclusion.');
      const [updated] = await sql`UPDATE faq_import_pairs SET review_decision=${decision}, resolved_by=${context.actorId},
        resolved_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=${pairId}
        RETURNING id, source_pair_number, validation_status, review_decision, duplicate_of, conflict_with, resolved_at`;
      if (decision === 'exclude' && pair.conflict_with) {
        await sql`UPDATE faq_import_pairs SET review_decision='include', resolved_by=${context.actorId},
          resolved_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
          WHERE faq_import_id=${importId} AND source_pair_number=${pair.conflict_with}
            AND review_decision='pending' AND jsonb_array_length(errors)=0`;
      }
      await this.audit(sql, tenantId, context, 'faq.pair_decided', importId,
        { pair_id: pairId, decision: pair.review_decision }, { pair_id: pairId, decision });
      return updated;
    });
  }

  private static async revalidatePairs(sql: any, importId: string, mapping: Record<string, string>) {
    const pairs = await sql`SELECT * FROM faq_import_pairs WHERE faq_import_id=${importId} ORDER BY source_pair_number`;
    for (const pair of pairs) {
      const checked = validate(pair.source_data, mapping, pair.corrections);
      await sql`UPDATE faq_import_pairs SET normalized_data=${sql.json(checked.normalized)}, safe_preview=${sql.json(checked.safePreview)},
        source_identity=${sourceIdentity(checked.normalized)}, errors=${sql.json(checked.errors)}, updated_at=CURRENT_TIMESTAMP WHERE id=${pair.id}`;
    }
  }

  private static async refreshCounts(sql: any, importId: string) {
    await sql`UPDATE faq_imports i SET valid_pair_count=c.valid, warning_pair_count=c.warning, invalid_pair_count=c.rejected, updated_at=CURRENT_TIMESTAMP
      FROM (SELECT COUNT(*) FILTER (WHERE validation_status='valid')::int AS valid, COUNT(*) FILTER (WHERE validation_status='warning')::int AS warning,
        COUNT(*) FILTER (WHERE validation_status='rejected')::int AS rejected FROM faq_import_pairs WHERE faq_import_id=${importId}) c WHERE i.id=${importId}`;
  }

  static async cancel(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM faq_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('FAQ import was not found.');
      if (item.status === 'cancelled') return item;
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be cancelled.');
      const [updated] = await sql`UPDATE faq_imports SET status='cancelled', cancelled_by=${context.actorId}, cancelled_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await sql`UPDATE document_ingestion_jobs SET status='cancelled', stage='cancelled', completed_at=CURRENT_TIMESTAMP WHERE id=${item.ingestion_job_id}`;
      await sql`UPDATE documents SET status='failed', updated_at=CURRENT_TIMESTAMP WHERE id=${item.document_id}`;
      await this.audit(sql, tenantId, context, 'faq.cancelled', importId, { status: item.status }, { status: 'cancelled' });
      return updated;
    });
  }

  static async confirm(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM faq_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('FAQ import was not found.');
      if (item.status === 'confirmed') return { import: item, created: 0, revised: 0, idempotent: true };
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be confirmed.');
      const [flags] = await sql`SELECT
        COUNT(*) FILTER (WHERE validation_status='rejected' AND review_decision <> 'exclude')::int AS rejected,
        COUNT(*) FILTER (WHERE (duplicate_of IS NOT NULL OR conflict_with IS NOT NULL) AND review_decision='pending')::int AS unresolved
        FROM faq_import_pairs WHERE faq_import_id=${importId}`;
      if (Number(flags.rejected) > 0) throw new Error('Correct or exclude all rejected pairs before confirming.');
      if (Number(flags.unresolved) > 0) throw new Error('Resolve all duplicate and conflicting question pairs before confirming.');
      await sql`UPDATE faq_imports SET status='confirming', updated_at=CURRENT_TIMESTAMP WHERE id=${importId}`;
      const pairs = await sql`SELECT * FROM faq_import_pairs WHERE faq_import_id=${importId} AND review_decision <> 'exclude' ORDER BY source_pair_number`;
      let created = 0;
      let revised = 0;
      for (const pair of pairs) {
        const values = pair.normalized_data as Record<string, unknown>;
        const trace = { faq_import_id: importId, document_id: item.document_id, source_pair_number: pair.source_pair_number, source_identity: pair.source_identity };
        const structured = { ...values, source: trace };
        const content = faqContent(values);
        const [source] = await sql`SELECT * FROM faq_sources WHERE tenant_id=${tenantId} AND source_identity=${pair.source_identity} FOR UPDATE`;
        if (!source) {
          const [knowledge] = await sql`INSERT INTO knowledge_items (tenant_id, kind, title, source_type, source_document_id, status, tags, metadata, created_by, updated_by)
            VALUES (${tenantId},'faq',${String(values.question)},'upload',${item.document_id},'draft','["faq"]'::jsonb,${sql.json(trace)},${context.actorId},${context.actorId}) RETURNING *`;
          await sql`INSERT INTO knowledge_item_versions (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
            VALUES (${tenantId},${knowledge.id},1,${String(values.question)},${content},${sql.json(structured)},${context.actorId})`;
          await sql`INSERT INTO faq_sources (tenant_id, source_identity, knowledge_item_id, first_document_id, last_document_id, last_import_id, last_source_pair_number)
            VALUES (${tenantId},${pair.source_identity},${knowledge.id},${item.document_id},${item.document_id},${importId},${pair.source_pair_number})`;
          created++;
        } else {
          const [knowledge] = await sql`SELECT * FROM knowledge_items WHERE id=${source.knowledge_item_id} FOR UPDATE`;
          const [latest] = await sql`SELECT title, content, structured_data FROM knowledge_item_versions WHERE knowledge_item_id=${knowledge.id} ORDER BY version DESC LIMIT 1`;
          if (latest?.title === String(values.question) && latest?.content === content) {
            await sql`UPDATE faq_sources SET last_document_id=${item.document_id}, last_import_id=${importId}, last_source_pair_number=${pair.source_pair_number}, updated_at=CURRENT_TIMESTAMP WHERE id=${source.id}`;
            continue;
          }
          const nextVersion = Number(knowledge.current_version) + 1;
          await sql`INSERT INTO knowledge_item_versions (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
            VALUES (${tenantId},${knowledge.id},${nextVersion},${String(values.question)},${content},${sql.json(structured)},${context.actorId})`;
          await sql`UPDATE knowledge_items SET title=${String(values.question)}, source_type='upload', source_document_id=${item.document_id}, status='draft', current_version=${nextVersion},
            metadata=${sql.json(trace)}, updated_by=${context.actorId}, updated_at=CURRENT_TIMESTAMP WHERE id=${knowledge.id}`;
          await sql`UPDATE faq_sources SET last_document_id=${item.document_id}, last_import_id=${importId}, last_source_pair_number=${pair.source_pair_number}, updated_at=CURRENT_TIMESTAMP WHERE id=${source.id}`;
          revised++;
        }
      }
      const [confirmed] = await sql`UPDATE faq_imports SET status='confirmed', confirmed_by=${context.actorId}, confirmed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await sql`UPDATE document_ingestion_jobs SET status='completed', stage='completed', progress=100, completed_at=CURRENT_TIMESTAMP WHERE id=${item.ingestion_job_id}`;
      await sql`UPDATE documents SET status='indexed', chunk_count=${pairs.length}, updated_at=CURRENT_TIMESTAMP WHERE id=${item.document_id}`;
      await this.audit(sql, tenantId, context, 'faq.confirmed', importId, { status: item.status }, { status: 'confirmed', created, revised });
      return { import: confirmed, created, revised, idempotent: false };
    });
  }
}
