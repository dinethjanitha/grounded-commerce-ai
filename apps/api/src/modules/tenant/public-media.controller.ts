import { Router, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { withTenantContext } from '@ai-saas/shared';

const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/:tenantId/:fileName', async (req: Request, res: Response): Promise<void> => {
  const { tenantId, fileName } = req.params;

  if (!UUID_REGEX.test(tenantId)) {
    res.status(400).json({ error: 'INVALID_TENANT_ID' });
    return;
  }

  // Extract asset ID by removing extension
  const assetId = fileName.split('.')[0];
  if (!UUID_REGEX.test(assetId)) {
    res.status(400).json({ error: 'INVALID_ASSET_ID' });
    return;
  }

  try {
    const asset = await withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`
        SELECT storage_path, mime_type, file_size_bytes
        FROM tenant_media_assets
        WHERE tenant_id = ${tenantId} AND id = ${assetId}
      `;
      return row;
    });

    if (!asset || !asset.storage_path) {
      res.status(404).json({ error: 'MEDIA_NOT_FOUND' });
      return;
    }

    // Path traversal safety check
    const resolvedPath = path.resolve(asset.storage_path);
    const expectedPrefix = path.resolve(process.cwd(), 'uploads/tenants', tenantId);
    if (!resolvedPath.startsWith(expectedPrefix)) {
      res.status(403).json({ error: 'ACCESS_DENIED' });
      return;
    }

    if (!fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'FILE_NOT_FOUND_ON_DISK' });
      return;
    }

    res.setHeader('Content-Type', asset.mime_type || 'application/octet-stream');
    res.setHeader('Content-Length', asset.file_size_bytes);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');

    const stream = fs.createReadStream(resolvedPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'FAILED_TO_STREAM_MEDIA' });
      }
    });
    stream.pipe(res);
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(500).json({ error: 'FAILED_TO_RETRIEVE_MEDIA', message: err?.message });
    }
  }
});

export { router as publicMediaRouter };
