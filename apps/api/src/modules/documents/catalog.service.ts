import crypto from 'node:crypto';
import { withTenantContext, type CatalogCorrectionDto, type CatalogMappingUpdateDto } from '@ai-saas/shared';
import type { KnowledgeAuditContext } from '../knowledge/knowledge.service.js';

const catalogFields = new Set(['name', 'sku', 'brand', 'price', 'sale_price', 'currency', 'stock_quantity', 'availability', 'description', 'category', 'image_url', 'product_url']);
const formulaPrefix = /^[\s]*[=+\-@\t\r]/;

function safeValue(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value);
  return formulaPrefix.test(text) ? `'${text}` : text;
}

function validUrl(value: string) {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol); } catch { return false; }
}

function validate(source: Record<string, unknown>, mapping: Record<string, string>, corrections: Record<string, unknown> = {}) {
  const normalized: Record<string, unknown> = {};
  for (const [header, field] of Object.entries(mapping)) normalized[field] = String(source[header] ?? '').trim();
  const attributes = Object.fromEntries(Object.entries(source).filter(([header, value]) => !mapping[header] && String(value ?? '').trim()).map(([header, value]) => [header, String(value).trim()]));
  if (Object.keys(attributes).length) normalized.attributes = attributes;
  Object.assign(normalized, corrections);
  const errors: Array<{ field: string; code: string; message: string }> = [];
  const name = String(normalized.name ?? '').trim();
  if (!name) errors.push({ field: 'name', code: 'NAME_REQUIRED', message: 'A product name is required.' });
  if (name.length > 500) errors.push({ field: 'name', code: 'NAME_TOO_LONG', message: 'Product name exceeds 500 characters.' });
  for (const field of ['price', 'sale_price']) {
    const price = String(normalized[field] ?? '').trim().replace(/,/g, '').replace(/^[^\d-]+/, '');
    if (price) {
      const number = Number(price);
      if (!Number.isFinite(number) || number < 0) errors.push({ field, code: 'PRICE_INVALID', message: 'Price must be a non-negative number.' });
      else normalized[field] = number.toString();
    }
  }
  const stock = String(normalized.stock_quantity ?? '').trim();
  if (stock) {
    if (!/^\d+$/.test(stock)) errors.push({ field: 'stock_quantity', code: 'QUANTITY_INVALID', message: 'Stock quantity must be a non-negative whole number.' });
    else normalized.stock_quantity = Number(stock);
  }
  const currency = String(normalized.currency ?? '').trim().toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) errors.push({ field: 'currency', code: 'CURRENCY_INVALID', message: 'Currency must be a three-letter code.' });
  if (currency) normalized.currency = currency;
  for (const field of ['image_url', 'product_url']) {
    const value = String(normalized[field] ?? '').trim();
    if (value && !validUrl(value)) errors.push({ field, code: 'URL_INVALID', message: 'Only absolute HTTP or HTTPS URLs are accepted.' });
  }
  return { normalized, errors, safePreview: Object.fromEntries(Object.entries(normalized).map(([key, value]) => [key, key === 'attributes' && value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([attribute, item]) => [attribute, safeValue(item)])) : safeValue(value)])) };
}

function sourceIdentity(values: Record<string, unknown>) {
  const sku = String(values.sku ?? '').trim().toLowerCase();
  const seed = sku ? `sku:${sku}` : `fallback:${String(values.name ?? '').trim().toLowerCase()}|${String(values.product_url ?? '').trim().toLowerCase()}`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 48);
}

function productContent(values: Record<string, unknown>) {
  const labels: Record<string, string> = { sku: 'SKU', brand: 'Brand', price: 'Price', sale_price: 'Sale price', currency: 'Currency', stock_quantity: 'Stock', availability: 'Availability', description: 'Description', category: 'Category', product_url: 'Product URL', image_url: 'Image URL' };
  return [`Product: ${values.name}`, ...Object.entries(labels).filter(([field]) => values[field] !== '' && values[field] !== undefined).map(([field, label]) => `${label}: ${values[field]}`)].join('\n');
}

export class CatalogService {
  private static async audit(sql: any, tenantId: string, context: KnowledgeAuditContext, action: string, importId: string, previous: unknown, next: unknown) {
    await sql`INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, target_type, target_id, previous_state, new_state, ip_address, request_id)
      VALUES (${tenantId},'tenant_user',${context.actorId},${action},'catalog_import',${importId},${sql.json(previous)},${sql.json(next)},${context.ipAddress || null},${context.requestId || null})`;
  }

  static async list(tenantId: string, query: { page: number; limit: number; status?: string }) {
    return withTenantContext(tenantId, async (sql) => {
      const offset = (query.page - 1) * query.limit;
      const rows: any[] = await sql`SELECT i.id, i.status, i.encoding, i.delimiter, i.newline_style, i.valid_row_count,
        i.warning_row_count, i.invalid_row_count, COALESCE(i.created_at,j.created_at) AS created_at,
        COALESCE(i.updated_at,j.created_at) AS updated_at, i.confirmed_at, i.cancelled_at,
        d.title AS filename, j.id AS job_id, j.status AS job_status, j.stage AS job_stage, j.progress AS job_progress,
        j.error_code, j.error_message, COUNT(*) OVER() AS total_count FROM document_ingestion_jobs j
        JOIN documents d ON d.id=j.document_id AND d.tenant_id=j.tenant_id
        LEFT JOIN catalog_imports i ON i.ingestion_job_id=j.id
        WHERE d.file_extension='csv' AND (${query.status || null}::varchar IS NULL OR COALESCE(i.status,j.status)=${query.status || null})
        ORDER BY COALESCE(i.updated_at,j.created_at) DESC LIMIT ${query.limit} OFFSET ${offset}`;
      return { imports: rows, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async get(tenantId: string, importId: string, query: { page: number; limit: number; status?: string }) {
    return withTenantContext(tenantId, async (sql) => {
      const [item]: any[] = await sql`SELECT i.*, d.title AS filename, j.status AS job_status, j.stage AS job_stage, j.progress AS job_progress,
        j.error_code, j.error_message FROM catalog_imports i JOIN documents d ON d.id=i.document_id
        JOIN document_ingestion_jobs j ON j.id=i.ingestion_job_id WHERE i.id=${importId}`;
      if (!item) throw new Error('Catalog import was not found.');
      const offset = (query.page - 1) * query.limit;
      const rows: any[] = await sql`SELECT id, source_row_number, source_identity, safe_preview, corrections,
        validation_status, errors, warnings, COUNT(*) OVER() AS total_count FROM catalog_import_rows
        WHERE catalog_import_id=${importId} AND (${query.status || null}::varchar IS NULL OR validation_status=${query.status || null})
        ORDER BY source_row_number LIMIT ${query.limit} OFFSET ${offset}`;
      return { import: item, rows, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async updateMapping(tenantId: string, importId: string, dto: CatalogMappingUpdateDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM catalog_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Catalog import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const headers = new Set<string>(item.headers);
      const mapping: Record<string, string> = {};
      for (const [header, field] of Object.entries(dto.column_mapping)) if (field) mapping[header] = field;
      if (Object.keys(mapping).some((header) => !headers.has(header)) || Object.values(mapping).some((field) => !catalogFields.has(field))) throw new Error('The mapping contains an unknown column or product field.');
      await this.revalidateRows(sql, tenantId, importId, mapping);
      await sql`UPDATE catalog_imports SET column_mapping=${sql.json(mapping)}, mapping_confidence=${sql.json(Object.fromEntries(Object.keys(mapping).map((key) => [key, 1])))},
        unmapped_columns=${sql.json([...headers].filter((header) => !mapping[header]))}, ambiguous_columns='[]'::jsonb, updated_at=CURRENT_TIMESTAMP WHERE id=${importId}`;
      await this.audit(sql, tenantId, context, 'catalog.mapping_changed', importId, item.column_mapping, mapping);
      return this.getWithin(sql, importId);
    });
  }

  static async correctRow(tenantId: string, importId: string, rowId: string, dto: CatalogCorrectionDto, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM catalog_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Catalog import was not found.');
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be changed.');
      const [row] = await sql`SELECT * FROM catalog_import_rows WHERE id=${rowId} AND catalog_import_id=${importId}`;
      if (!row) throw new Error('Catalog row was not found.');
      const corrections = { ...row.corrections, ...dto.values };
      const checked = validate(row.source_data, item.column_mapping, corrections);
      const status = checked.errors.length ? 'rejected' : row.warnings.length ? 'warning' : 'valid';
      await sql`UPDATE catalog_import_rows SET corrections=${sql.json(corrections)}, normalized_data=${sql.json(checked.normalized)}, safe_preview=${sql.json(checked.safePreview)},
        source_identity=${sourceIdentity(checked.normalized)}, validation_status=${status}, errors=${sql.json(checked.errors)}, updated_at=CURRENT_TIMESTAMP WHERE id=${rowId}`;
      await this.refreshCounts(sql, importId);
      await this.audit(sql, tenantId, context, 'catalog.row_corrected', importId, { row_id: rowId, corrections: row.corrections }, { row_id: rowId, corrections });
      return (await sql`SELECT id, source_row_number, safe_preview, corrections, validation_status, errors, warnings FROM catalog_import_rows WHERE id=${rowId}`)[0];
    });
  }

  private static async revalidateRows(sql: any, tenantId: string, importId: string, mapping: Record<string, string>) {
    const rows = await sql`SELECT * FROM catalog_import_rows WHERE catalog_import_id=${importId} ORDER BY source_row_number`;
    for (const row of rows) {
      const checked = validate(row.source_data, mapping, row.corrections);
      const status = checked.errors.length ? 'rejected' : row.warnings.length ? 'warning' : 'valid';
      await sql`UPDATE catalog_import_rows SET normalized_data=${sql.json(checked.normalized)}, safe_preview=${sql.json(checked.safePreview)}, source_identity=${sourceIdentity(checked.normalized)},
        validation_status=${status}, errors=${sql.json(checked.errors)}, updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${row.id}`;
    }
    await this.refreshCounts(sql, importId);
  }

  private static async refreshCounts(sql: any, importId: string) {
    await sql`UPDATE catalog_imports i SET valid_row_count=c.valid, warning_row_count=c.warning, invalid_row_count=c.rejected, updated_at=CURRENT_TIMESTAMP
      FROM (SELECT COUNT(*) FILTER (WHERE validation_status='valid')::int AS valid, COUNT(*) FILTER (WHERE validation_status='warning')::int AS warning,
        COUNT(*) FILTER (WHERE validation_status='rejected')::int AS rejected FROM catalog_import_rows WHERE catalog_import_id=${importId}) c WHERE i.id=${importId}`;
  }

  private static async getWithin(sql: any, importId: string) {
    return (await sql`SELECT * FROM catalog_imports WHERE id=${importId}`)[0];
  }

  static async cancel(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM catalog_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Catalog import was not found.');
      if (item.status === 'cancelled') return item;
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be cancelled.');
      const [updated] = await sql`UPDATE catalog_imports SET status='cancelled', cancelled_by=${context.actorId}, cancelled_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await sql`UPDATE document_ingestion_jobs SET status='cancelled', stage='cancelled', completed_at=CURRENT_TIMESTAMP WHERE id=${item.ingestion_job_id}`;
      await sql`UPDATE documents SET status='failed', updated_at=CURRENT_TIMESTAMP WHERE id=${item.document_id}`;
      await this.audit(sql, tenantId, context, 'catalog.cancelled', importId, { status: item.status }, { status: 'cancelled' });
      return updated;
    });
  }

  static async confirm(tenantId: string, importId: string, context: KnowledgeAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`SELECT * FROM catalog_imports WHERE id=${importId} FOR UPDATE`;
      if (!item) throw new Error('Catalog import was not found.');
      if (item.status === 'confirmed') return { import: item, created: 0, revised: 0, idempotent: true };
      if (item.status !== 'awaiting_review') throw new Error('Only imports awaiting review can be confirmed.');
      if (Number(item.invalid_row_count) > 0) throw new Error('Correct or remap all rejected rows before confirming.');
      await sql`UPDATE catalog_imports SET status='confirming', updated_at=CURRENT_TIMESTAMP WHERE id=${importId}`;
      const rows = await sql`SELECT * FROM catalog_import_rows WHERE catalog_import_id=${importId} ORDER BY source_row_number`;
      let created = 0; let revised = 0;
      for (const row of rows) {
        const values = row.normalized_data as Record<string, unknown>;
        const trace = { catalog_import_id: importId, document_id: item.document_id, source_row_number: row.source_row_number, source_identity: row.source_identity };
        const structured = { ...values, source: trace };
        const content = productContent(values);
        const [source] = await sql`SELECT * FROM catalog_product_sources WHERE tenant_id=${tenantId} AND source_identity=${row.source_identity} FOR UPDATE`;
        if (!source) {
          const [knowledge] = await sql`INSERT INTO knowledge_items (tenant_id, kind, title, source_type, source_document_id, status, tags, metadata, created_by, updated_by)
            VALUES (${tenantId},'product',${String(values.name)},'upload',${item.document_id},'draft','["catalog"]'::jsonb,${sql.json(trace)},${context.actorId},${context.actorId}) RETURNING *`;
          await sql`INSERT INTO knowledge_item_versions (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
            VALUES (${tenantId},${knowledge.id},1,${String(values.name)},${content},${sql.json(structured)},${context.actorId})`;
          await sql`INSERT INTO catalog_product_sources (tenant_id, source_identity, knowledge_item_id, first_document_id, last_document_id, last_import_id, last_source_row_number)
            VALUES (${tenantId},${row.source_identity},${knowledge.id},${item.document_id},${item.document_id},${importId},${row.source_row_number})`;
          created++;
        } else {
          const [knowledge] = await sql`SELECT * FROM knowledge_items WHERE id=${source.knowledge_item_id} FOR UPDATE`;
          const nextVersion = Number(knowledge.current_version) + 1;
          await sql`INSERT INTO knowledge_item_versions (tenant_id, knowledge_item_id, version, title, content, structured_data, created_by)
            VALUES (${tenantId},${knowledge.id},${nextVersion},${String(values.name)},${content},${sql.json(structured)},${context.actorId})`;
          await sql`UPDATE knowledge_items SET title=${String(values.name)}, source_type='upload', source_document_id=${item.document_id}, status='draft', current_version=${nextVersion},
            metadata=${sql.json(trace)}, updated_by=${context.actorId}, updated_at=CURRENT_TIMESTAMP WHERE id=${knowledge.id}`;
          await sql`UPDATE catalog_product_sources SET last_document_id=${item.document_id}, last_import_id=${importId}, last_source_row_number=${row.source_row_number}, updated_at=CURRENT_TIMESTAMP WHERE id=${source.id}`;
          revised++;
        }
      }
      const [confirmed] = await sql`UPDATE catalog_imports SET status='confirmed', confirmed_by=${context.actorId}, confirmed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=${importId} RETURNING *`;
      await sql`UPDATE document_ingestion_jobs SET status='completed', stage='completed', progress=100, completed_at=CURRENT_TIMESTAMP WHERE id=${item.ingestion_job_id}`;
      await sql`UPDATE documents SET status='indexed', chunk_count=${rows.length}, updated_at=CURRENT_TIMESTAMP WHERE id=${item.document_id}`;
      await this.audit(sql, tenantId, context, 'catalog.confirmed', importId, { status: item.status }, { status: 'confirmed', created, revised });
      return { import: confirmed, created, revised, idempotent: false };
    });
  }
}
