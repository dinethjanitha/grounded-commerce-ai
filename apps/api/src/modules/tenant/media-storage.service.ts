import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { withTenantContext, type TenantMediaAsset } from '@ai-saas/shared';
import { env } from '../../config/env.js';

export interface UploadMediaInput {
  tenantId: string;
  originalFileName: string;
  buffer: Buffer;
  mimeType: string;
  assetKind?: 'product' | 'faq' | 'document' | 'general';
  metadata?: Record<string, unknown>;
}

export class MediaStorageService {
  private static readonly MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
  private static readonly BASE_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads/tenants');

  static async storeConversationMedia(tenantId: string, attachmentId: string, buffer: Buffer, mimeType: string): Promise<string> {
    if (!buffer.length || buffer.length > this.MAX_FILE_SIZE_BYTES) throw new Error('MEDIA_STORAGE_SIZE_INVALID');
    const extension = mimeType === 'image/png' ? '.png' : mimeType === 'image/webp' ? '.webp' : mimeType === 'audio/ogg' ? '.ogg' : mimeType === 'audio/mp4' ? '.m4a' : mimeType === 'application/pdf' ? '.pdf' : '.bin';
    const targetDir = path.join(this.BASE_UPLOAD_DIR, tenantId, 'private');
    await fs.mkdir(targetDir, { recursive: true });
    const targetPath = path.join(targetDir, `${attachmentId}${extension}`);
    await fs.writeFile(targetPath, buffer, { flag: 'wx' }).catch(async (error: any) => {
      if (error?.code !== 'EEXIST') throw error;
    });
    return targetPath;
  }

  /**
   * Validate buffer against image magic bytes
   */
  static validateImageBuffer(buffer: Buffer): { isValid: boolean; detectedMime: string; ext: string } {
    if (!buffer || buffer.length < 12) {
      return { isValid: false, detectedMime: '', ext: '' };
    }

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { isValid: true, detectedMime: 'image/jpeg', ext: '.jpg' };
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return { isValid: true, detectedMime: 'image/png', ext: '.png' };
    }

    // WebP: RIFF .... WEBP
    if (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { isValid: true, detectedMime: 'image/webp', ext: '.webp' };
    }

    // GIF: GIF87a or GIF89a
    const gifHeader = buffer.subarray(0, 4).toString('ascii');
    if (gifHeader === 'GIF8') {
      return { isValid: true, detectedMime: 'image/gif', ext: '.gif' };
    }

    return { isValid: false, detectedMime: '', ext: '' };
  }

  /**
   * Securely saves an uploaded image for a tenant
   */
  static async uploadMedia(input: UploadMediaInput): Promise<TenantMediaAsset> {
    const { tenantId, originalFileName, buffer, assetKind = 'product', metadata = {} } = input;

    if (buffer.length > this.MAX_FILE_SIZE_BYTES) {
      throw new Error(`FILE_TOO_LARGE: Image exceeds maximum allowed size of ${this.MAX_FILE_SIZE_BYTES / (1024 * 1024)}MB`);
    }

    const { isValid, detectedMime, ext } = this.validateImageBuffer(buffer);
    if (!isValid) {
      throw new Error('INVALID_IMAGE_FORMAT: File signature does not match allowed image formats (JPEG, PNG, WebP, GIF)');
    }

    const assetId = crypto.randomUUID();
    const sanitizedOriginal = path.basename(originalFileName).slice(0, 200) || `upload${ext}`;
    const targetDir = path.join(this.BASE_UPLOAD_DIR, tenantId);
    await fs.mkdir(targetDir, { recursive: true });

    const safeFileName = `${assetId}${ext}`;
    const storagePath = path.join(targetDir, safeFileName);

    // Save to local disk storage
    await fs.writeFile(storagePath, buffer);

    const apiBase = (env.API_PUBLIC_URL || 'http://localhost:4000').replace(/\/+$/, '');
    const publicUrl = `${apiBase}/api/v1/public/media/${tenantId}/${assetId}${ext}`;

    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`
        INSERT INTO tenant_media_assets (
          id, tenant_id, file_name, file_size_bytes, mime_type,
          storage_path, public_url, asset_kind, metadata
        ) VALUES (
          ${assetId}, ${tenantId}, ${sanitizedOriginal}, ${buffer.length}, ${detectedMime},
          ${storagePath}, ${publicUrl}, ${assetKind}, ${sql.json(metadata)}
        ) RETURNING *
      `;

      return row as TenantMediaAsset;
    });
  }

  /**
   * Retrieves asset metadata by ID
   */
  static async getAsset(tenantId: string, assetId: string): Promise<TenantMediaAsset | null> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`
        SELECT * FROM tenant_media_assets
        WHERE tenant_id = ${tenantId} AND id = ${assetId}
      `;
      return (row as TenantMediaAsset) || null;
    });
  }

  /**
   * Lists media assets for a tenant
   */
  static async listAssets(tenantId: string, kind?: string, limit = 50): Promise<TenantMediaAsset[]> {
    return withTenantContext(tenantId, async (sql: any) => {
      const rows = await sql`
        SELECT * FROM tenant_media_assets
        WHERE tenant_id = ${tenantId}
          AND (${kind || null}::varchar IS NULL OR asset_kind = ${kind || null})
        ORDER BY created_at DESC
        LIMIT ${limit}
      `;
      return rows as TenantMediaAsset[];
    });
  }

  /**
   * Deletes an asset from database and disk
   */
  static async deleteAsset(tenantId: string, assetId: string): Promise<boolean> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`
        DELETE FROM tenant_media_assets
        WHERE tenant_id = ${tenantId} AND id = ${assetId}
        RETURNING storage_path
      `;

      if (row?.storage_path) {
        try {
          await fs.unlink(row.storage_path);
        } catch {
          // Ignore missing file on disk
        }
        return true;
      }
      return false;
    });
  }
}
