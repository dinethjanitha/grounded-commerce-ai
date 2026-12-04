import path from 'node:path';
import { withTenantContext, type CreateProductDto, type UpdateProductDto } from '@ai-saas/shared';
import { MediaStorageService } from '../tenant/media-storage.service.js';
import { fetchExternalImageBuffer } from '../../security/ssrf-filter.js';

export interface ProductRecord {
  id: string;
  tenant_id: string;
  name: string;
  sku: string;
  brand: string | null;
  price: number;
  sale_price: number | null;
  currency: string;
  stock_quantity: number;
  availability: string;
  category: string | null;
  description: string | null;
  image_url: string | null;
  media_asset_id: string | null;
  product_url: string | null;
  tags: string[];
  status: string;
  created_at: string;
  updated_at: string;
}

export class ProductManagementService {
  private static async enqueueKnowledgeJob(
    sql: any,
    tenantId: string,
    itemId: string,
    versionNumber: number | null,
    jobType: 'index' | 'delete',
  ): Promise<void> {
    if (jobType === 'delete') {
      await sql`
        INSERT INTO knowledge_jobs (tenant_id, knowledge_item_id, job_type)
        VALUES (${tenantId}, ${itemId}, 'delete')
        ON CONFLICT DO NOTHING
      `;
      return;
    }

    if (versionNumber == null) return;

    await sql`
      INSERT INTO knowledge_jobs (tenant_id, knowledge_item_id, version_id, job_type, generation_id, configuration_checksum)
      SELECT ${tenantId}, ${itemId}, v.id, 'index', g.id, g.configuration_checksum
      FROM knowledge_item_versions v
      CROSS JOIN LATERAL (
        SELECT id, configuration_checksum
        FROM embedding_index_generations
        WHERE status IN ('building', 'active')
        ORDER BY CASE status WHEN 'building' THEN 0 ELSE 1 END, created_at DESC
        LIMIT 1
      ) g
      WHERE v.tenant_id = ${tenantId} AND v.knowledge_item_id = ${itemId} AND v.version = ${versionNumber}
      ON CONFLICT DO NOTHING
    `;

    await sql`
      INSERT INTO knowledge_jobs (tenant_id, knowledge_item_id, version_id, job_type)
      SELECT ${tenantId}, ${itemId}, v.id, 'index'
      FROM knowledge_item_versions v
      WHERE v.tenant_id = ${tenantId}
        AND v.knowledge_item_id = ${itemId}
        AND v.version = ${versionNumber}
        AND NOT EXISTS (SELECT 1 FROM embedding_index_generations WHERE status IN ('building', 'active'))
      ON CONFLICT DO NOTHING
    `;
  }

  /**
   * Asynchronously mirrors an external product image into tenant_media_assets
   * to guarantee high availability and protect against broken external CDN links.
   */
  static async mirrorExternalImage(tenantId: string, productId: string, externalUrl: string): Promise<void> {
    try {
      if (!externalUrl.startsWith('http://') && !externalUrl.startsWith('https://')) {
        return;
      }
      if (externalUrl.includes('/api/v1/public/media/')) {
        return;
      }

      const { buffer, mimeType } = await fetchExternalImageBuffer(externalUrl);
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(externalUrl);
      } catch {
        parsedUrl = new URL('https://placeholder.internal/photo.jpg');
      }
      const rawBase = path.basename(parsedUrl.pathname);
      const originalFileName = rawBase && rawBase.includes('.') ? rawBase : 'product_image.jpg';

      const asset = await MediaStorageService.uploadMedia({
        tenantId,
        originalFileName,
        buffer,
        mimeType: mimeType || 'image/jpeg',
        assetKind: 'product',
        metadata: { mirrored_from: externalUrl, product_id: productId }
      });

      if (!asset?.public_url) return;

      await withTenantContext(tenantId, async (sql: any) => {
        const [existing] = await sql`
          SELECT metadata FROM knowledge_items WHERE tenant_id = ${tenantId} AND id = ${productId}
        `;
        if (!existing) return;
        const currentMeta = (existing.metadata || {}) as Record<string, any>;
        const updatedMeta = { ...currentMeta, image_url: asset.public_url, media_asset_id: asset.id };

        await sql`
          UPDATE knowledge_items
          SET metadata = ${sql.json(updatedMeta)}, updated_at = CURRENT_TIMESTAMP
          WHERE tenant_id = ${tenantId} AND id = ${productId}
        `;

        await sql`
          UPDATE knowledge_item_versions
          SET structured_data = ${sql.json(updatedMeta)}
          WHERE tenant_id = ${tenantId} AND knowledge_item_id = ${productId} AND version = (
            SELECT MAX(version) FROM knowledge_item_versions WHERE tenant_id = ${tenantId} AND knowledge_item_id = ${productId}
          )
        `;

        const [latest] = await sql`
          SELECT published_version FROM knowledge_items WHERE tenant_id = ${tenantId} AND id = ${productId}
        `;
        await this.enqueueKnowledgeJob(sql, tenantId, productId, latest?.published_version ? Number(latest.published_version) : null, 'index');
      });
    } catch (err: any) {
      console.warn(`[ProductManagementService] Background image mirror skipped for product ${productId}:`, err?.message || err);
    }
  }

  /**
   * Formats product fields into text content for embedding and RAG search
   */
  private static formatProductContent(dto: CreateProductDto): string {
    const lines = [
      `Product: ${dto.name}`,
      `SKU: ${dto.sku}`,
      dto.brand ? `Brand: ${dto.brand}` : null,
      `Price: ${dto.price}`,
      dto.sale_price ? `Sale Price: ${dto.sale_price}` : null,
      `Currency: ${dto.currency || 'LKR'}`,
      `Stock: ${dto.stock_quantity ?? 0}`,
      `Availability: ${dto.availability || 'in_stock'}`,
      dto.category ? `Category: ${dto.category}` : null,
      dto.image_url ? `Image URL: ${dto.image_url}` : null,
      dto.product_url ? `Product URL: ${dto.product_url}` : null,
      dto.description ? `Description: ${dto.description}` : null,
    ].filter(Boolean);

    return lines.join('\n');
  }

  /**
   * Creates a single product with direct image and structured metadata
   */
  static async createProduct(tenantId: string, dto: CreateProductDto, actorId?: string): Promise<ProductRecord> {
    const result = await withTenantContext(tenantId, async (sql: any) => {
      // 1. If media_asset_id provided but image_url is missing, resolve public_url from tenant_media_assets
      let resolvedImageUrl = dto.image_url || null;
      if (dto.media_asset_id && !resolvedImageUrl) {
        const [asset] = await sql`
          SELECT public_url FROM tenant_media_assets
          WHERE tenant_id = ${tenantId} AND id = ${dto.media_asset_id}
        `;
        if (asset?.public_url) {
          resolvedImageUrl = asset.public_url;
        }
      }

      const structuredData = {
        name: dto.name,
        sku: dto.sku,
        brand: dto.brand || null,
        price: Number(dto.price),
        sale_price: dto.sale_price ? Number(dto.sale_price) : null,
        currency: dto.currency || 'LKR',
        stock_quantity: Number(dto.stock_quantity ?? 0),
        availability: dto.availability || 'in_stock',
        category: dto.category || null,
        description: dto.description || null,
        image_url: resolvedImageUrl,
        media_asset_id: dto.media_asset_id || null,
        product_url: dto.product_url || null,
      };

      const content = this.formatProductContent({ ...dto, image_url: resolvedImageUrl });

      // 2. Insert into knowledge_items
      const [knowledgeItem] = await sql`
        INSERT INTO knowledge_items (
          tenant_id, kind, title, source_type, language, status,
          current_version, published_version, tags, metadata,
          created_by, updated_by, published_at
        ) VALUES (
          ${tenantId}, 'product', ${dto.name}, 'manual', 'en', 'published',
          1, 1, ${sql.json(dto.tags || ['catalog'])}, ${sql.json(structuredData)},
          ${actorId || null}, ${actorId || null}, CURRENT_TIMESTAMP
        ) RETURNING *
      `;

      // 3. Insert into knowledge_item_versions
      await sql`
        INSERT INTO knowledge_item_versions (
          tenant_id, knowledge_item_id, version, title, content,
          structured_data, created_by
        ) VALUES (
          ${tenantId}, ${knowledgeItem.id}, 1, ${dto.name}, ${content},
          ${sql.json(structuredData)}, ${actorId || null}
        )
      `;

      await this.enqueueKnowledgeJob(sql, tenantId, knowledgeItem.id, 1, 'index');

      return {
        id: knowledgeItem.id,
        tenant_id: tenantId,
        ...structuredData,
        tags: dto.tags || ['catalog'],
        status: knowledgeItem.status,
        created_at: knowledgeItem.created_at,
        updated_at: knowledgeItem.updated_at,
      };
    });

    if (result.image_url && !result.image_url.includes('/api/v1/public/media/')) {
      this.mirrorExternalImage(tenantId, result.id, result.image_url).catch(() => {});
    }

    return result;
  }

  /**
   * Updates an existing product
   */
  static async updateProduct(
    tenantId: string,
    productId: string,
    dto: UpdateProductDto,
    actorId?: string
  ): Promise<ProductRecord> {
    const result = await withTenantContext(tenantId, async (sql: any) => {
      const [existing] = await sql`
        SELECT * FROM knowledge_items
        WHERE tenant_id = ${tenantId} AND id = ${productId} AND kind = 'product'
        FOR UPDATE
      `;

      if (!existing) {
        throw new Error(`PRODUCT_NOT_FOUND: Product ${productId} does not exist`);
      }

      const existingData = (existing.metadata || {}) as Record<string, unknown>;

      let resolvedImageUrl = dto.image_url !== undefined ? dto.image_url : (existingData.image_url as string | null);
      if (dto.media_asset_id && !dto.image_url) {
        const [asset] = await sql`
          SELECT public_url FROM tenant_media_assets
          WHERE tenant_id = ${tenantId} AND id = ${dto.media_asset_id}
        `;
        if (asset?.public_url) {
          resolvedImageUrl = asset.public_url;
        }
      }

      const mergedData = {
        name: dto.name ?? existingData.name ?? existing.title,
        sku: dto.sku ?? existingData.sku ?? '',
        brand: dto.brand !== undefined ? dto.brand : existingData.brand,
        price: dto.price !== undefined ? Number(dto.price) : Number(existingData.price || 0),
        sale_price: dto.sale_price !== undefined ? (dto.sale_price ? Number(dto.sale_price) : null) : existingData.sale_price,
        currency: dto.currency ?? existingData.currency ?? 'LKR',
        stock_quantity: dto.stock_quantity !== undefined ? Number(dto.stock_quantity) : Number(existingData.stock_quantity || 0),
        availability: dto.availability ?? existingData.availability ?? 'in_stock',
        category: dto.category !== undefined ? dto.category : existingData.category,
        description: dto.description !== undefined ? dto.description : existingData.description,
        image_url: resolvedImageUrl,
        media_asset_id: dto.media_asset_id !== undefined ? dto.media_asset_id : existingData.media_asset_id,
        product_url: dto.product_url !== undefined ? dto.product_url : existingData.product_url,
      };

      const newVersion = Number(existing.current_version || 1) + 1;
      const content = this.formatProductContent(mergedData as any);

      // Create new version row
      await sql`
        INSERT INTO knowledge_item_versions (
          tenant_id, knowledge_item_id, version, title, content,
          structured_data, created_by
        ) VALUES (
          ${tenantId}, ${productId}, ${newVersion}, ${mergedData.name}, ${content},
          ${sql.json(mergedData)}, ${actorId || null}
        )
      `;

      // Update knowledge_items row
      const [updated] = await sql`
        UPDATE knowledge_items
        SET title = ${mergedData.name},
            current_version = ${newVersion},
            published_version = ${newVersion},
            metadata = ${sql.json(mergedData)},
            updated_by = ${actorId || null},
            updated_at = CURRENT_TIMESTAMP
        WHERE tenant_id = ${tenantId} AND id = ${productId}
        RETURNING *
      `;

      await this.enqueueKnowledgeJob(sql, tenantId, productId, newVersion, 'index');

      return {
        id: updated.id,
        tenant_id: tenantId,
        ...mergedData,
        tags: updated.tags || [],
        status: updated.status,
        created_at: updated.created_at,
        updated_at: updated.updated_at,
      } as ProductRecord;
    });

    if (result.image_url && !result.image_url.includes('/api/v1/public/media/')) {
      this.mirrorExternalImage(tenantId, result.id, result.image_url).catch(() => {});
    }

    return result;
  }

  /**
   * Retrieves single product by ID
   */
  static async getProduct(tenantId: string, productId: string): Promise<ProductRecord | null> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [item] = await sql`
        SELECT * FROM knowledge_items
        WHERE tenant_id = ${tenantId} AND id = ${productId} AND kind = 'product'
      `;

      if (!item) return null;
      const meta = item.metadata || {};

      return {
        id: item.id,
        tenant_id: tenantId,
        name: item.title,
        sku: meta.sku || '',
        brand: meta.brand || null,
        price: Number(meta.price || 0),
        sale_price: meta.sale_price ? Number(meta.sale_price) : null,
        currency: meta.currency || 'LKR',
        stock_quantity: Number(meta.stock_quantity || 0),
        availability: meta.availability || 'in_stock',
        category: meta.category || null,
        description: meta.description || null,
        image_url: meta.image_url || null,
        media_asset_id: meta.media_asset_id || null,
        product_url: meta.product_url || null,
        tags: item.tags || [],
        status: item.status,
        created_at: item.created_at,
        updated_at: item.updated_at,
      };
    });
  }

  /**
   * Lists products with optional search and category filters
   */
  static async listProducts(
    tenantId: string,
    options: { search?: string; category?: string; limit?: number; offset?: number } = {}
  ): Promise<{ products: ProductRecord[]; total: number }> {
    const { search, category, limit = 50, offset = 0 } = options;

    return withTenantContext(tenantId, async (sql: any) => {
      const rows = await sql`
        SELECT *, COUNT(*) OVER() as total_count
        FROM knowledge_items
        WHERE tenant_id = ${tenantId}
          AND kind = 'product'
          AND status != 'archived'
          AND (${category || null}::varchar IS NULL OR metadata->>'category' ILIKE ${'%' + (category || '') + '%'})
          AND (
            ${search || null}::varchar IS NULL OR
            title ILIKE ${'%' + (search || '') + '%'} OR
            metadata->>'sku' ILIKE ${'%' + (search || '') + '%'} OR
            metadata->>'brand' ILIKE ${'%' + (search || '') + '%'}
          )
        ORDER BY updated_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;

      const total = Number(rows[0]?.total_count || 0);

      const products: ProductRecord[] = rows.map((item: any) => {
        const meta = item.metadata || {};
        return {
          id: item.id,
          tenant_id: tenantId,
          name: item.title,
          sku: meta.sku || '',
          brand: meta.brand || null,
          price: Number(meta.price || 0),
          sale_price: meta.sale_price ? Number(meta.sale_price) : null,
          currency: meta.currency || 'LKR',
          stock_quantity: Number(meta.stock_quantity || 0),
          availability: meta.availability || 'in_stock',
          category: meta.category || null,
          description: meta.description || null,
          image_url: meta.image_url || null,
          media_asset_id: meta.media_asset_id || null,
          product_url: meta.product_url || null,
          tags: item.tags || [],
          status: item.status,
          created_at: item.created_at,
          updated_at: item.updated_at,
        };
      });

      return { products, total };
    });
  }

  /**
   * Archives a product (soft delete)
   */
  static async deleteProduct(tenantId: string, productId: string): Promise<boolean> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [updated] = await sql`
        UPDATE knowledge_items
        SET status = 'archived', updated_at = CURRENT_TIMESTAMP
        WHERE tenant_id = ${tenantId} AND id = ${productId} AND kind = 'product'
        RETURNING id
      `;
      if (updated?.id) {
        await this.enqueueKnowledgeJob(sql, tenantId, productId, null, 'delete');
      }
      return Boolean(updated?.id);
    });
  }
}
