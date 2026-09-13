import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { withTenantContext } from '@ai-saas/shared';
import { decryptSecret } from '../../../security/secret-encryption.js';
import { env } from '../../../config/env.js';

export interface WhatsAppMediaDownloadResult {
  buffer: Buffer;
  mimeType: string;
  fileSize: number;
  sha256: string;
}

export class SecurityError extends Error {
  constructor(message: string) {
    super(`SECURITY_ERROR: ${message}`);
    this.name = 'SecurityError';
  }
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [b1, b2] = parts;
    if (b1 === 10) return true;
    if (b1 === 172 && b2 >= 16 && b2 <= 31) return true;
    if (b1 === 192 && b2 === 168) return true;
    if (b1 === 127) return true; // Loopback
    if (b1 === 169 && b2 === 254) return true; // Link-local
    if (b1 === 0) return true;
  } else if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc00:') || normalized.startsWith('fd00:')) return true;
  }
  return false;
}

export function validateMediaUrl(targetUrl: string): URL {
  let url: URL;
  try {
    url = new URL(targetUrl);
  } catch {
    throw new SecurityError('Invalid media URL');
  }

  if (url.protocol !== 'https:') {
    throw new SecurityError('HTTPS protocol required for media download');
  }

  const hostname = url.hostname.toLowerCase();
  const isAllowedHost =
    hostname === 'lookaside.fbsbx.com' ||
    hostname.endsWith('.whatsapp.net') ||
    hostname.endsWith('.fbcdn.net');

  if (!isAllowedHost) {
    throw new SecurityError(`Unauthorized media origin: ${hostname}`);
  }

  return url;
}

export function validateMagicBytes(buffer: Buffer, expectedType: 'image' | 'audio' | 'document'): string {
  if (buffer.length < 4) throw new SecurityError('Corrupted or empty media payload');

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  // WebP: RIFF ... WEBP
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  // OGG (Opus audio used by WhatsApp voice notes): 4F 67 67 53 ("OggS")
  if (buffer.toString('ascii', 0, 4) === 'OggS') {
    return 'audio/ogg';
  }
  // PDF: 25 50 44 46 ("%PDF")
  if (buffer.toString('ascii', 0, 4) === '%PDF') {
    return 'application/pdf';
  }

  if (expectedType === 'audio') {
    // Some audio files might be MP4 / AAC / M4A (ftyp)
    if (buffer.length >= 8 && buffer.toString('ascii', 4, 8) === 'ftyp') {
      return 'audio/mp4';
    }
  }

  throw new SecurityError(`Invalid or spoofed file signature for type ${expectedType}`);
}

export class WhatsAppMediaService {
  private static readonly MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
  private static readonly MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB

  static async downloadMedia(
    tenantId: string,
    connectionId: string,
    mediaId: string,
    mediaType: 'image' | 'audio' | 'document' = 'image'
  ): Promise<WhatsAppMediaDownloadResult> {
    const maxBytes = mediaType === 'audio' ? this.MAX_AUDIO_BYTES : this.MAX_IMAGE_BYTES;

    // 1. Fetch connection token securely
    const connectionRows: any[] = await withTenantContext(tenantId, (sql: any) =>
      sql`SELECT phone_number_id, access_token_ciphertext FROM tenant_whatsapp_connections WHERE tenant_id=${tenantId} AND id=${connectionId} AND status='active'`
    );
    const connection = connectionRows[0];
    if (!connection) throw new Error('WHATSAPP_CONNECTION_NOT_ACTIVE');

    const token = decryptSecret(connection.access_token_ciphertext);
    const graphVersion = env.WHATSAPP_GRAPH_VERSION || 'v21.0';

    // 2. Query Meta Graph API for the temporary media URL
    const metaResponse = await fetch(`https://graph.facebook.com/${graphVersion}/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!metaResponse.ok) {
      throw new Error(`META_GRAPH_MEDIA_METADATA_FAILED: ${metaResponse.status}`);
    }

    const metaData = (await metaResponse.json()) as any;
    const downloadUrl = metaData?.url;
    if (typeof downloadUrl !== 'string') {
      throw new Error('META_GRAPH_MEDIA_URL_MISSING');
    }

    // 3. Download media using SSRF-hardened fetch
    let currentUrl = validateMediaUrl(downloadUrl);

    for (let redirectCount = 0; redirectCount < 3; redirectCount++) {
      // Pre-connect DNS IP validation
      const addresses = await dns.lookup(currentUrl.hostname, { all: true });
      for (const addr of addresses) {
        if (isPrivateIp(addr.address)) {
          throw new SecurityError(`Blocked private IP resolution: ${addr.address}`);
        }
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);

      const response = await fetch(currentUrl.toString(), {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      // Handle redirects manually to inspect target destination
      if ([301, 302, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new SecurityError('Missing redirect location');
        currentUrl = validateMediaUrl(new URL(location, currentUrl).toString());
        continue;
      }

      if (!response.ok) {
        throw new Error(`MEDIA_DOWNLOAD_FAILED: ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('MEDIA_BODY_EMPTY');

      let totalBytes = 0;
      const chunks: Uint8Array[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.length;
        if (totalBytes > maxBytes) {
          controller.abort();
          throw new SecurityError(`PAYLOAD_TOO_LARGE: Media exceeded ${maxBytes} bytes ceiling`);
        }
        chunks.push(value);
      }

      const buffer = Buffer.concat(chunks);
      const mimeType = validateMagicBytes(buffer, mediaType);
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

      return {
        buffer,
        mimeType,
        fileSize: totalBytes,
        sha256,
      };
    }

    throw new SecurityError('Too many redirects during media download');
  }
}
