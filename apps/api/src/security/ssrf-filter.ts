import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Checks whether an IP address belongs to private, loopback, link-local, or reserved ranges.
 */
export function isPrivateIp(ip: string): boolean {
  if (!net.isIP(ip)) {
    return true; // Malformed IP treated as unsafe
  }

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  let cleanIp = ip;
  if (cleanIp.startsWith('::ffff:')) {
    cleanIp = cleanIp.slice(7);
  }

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    const [b0, b1] = parts;

    // 0.0.0.0/8 (Current network)
    if (b0 === 0) return true;
    // 10.0.0.0/8 (Private)
    if (b0 === 10) return true;
    // 127.0.0.0/8 (Loopback)
    if (b0 === 127) return true;
    // 169.254.0.0/16 (Link-local, AWS/GCP metadata)
    if (b0 === 169 && b1 === 254) return true;
    // 172.16.0.0/12 (Private: 172.16.0.0 - 172.31.255.255)
    if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;
    // 192.168.0.0/16 (Private)
    if (b0 === 192 && b1 === 168) return true;
    // 100.64.0.0/10 (Carrier-grade NAT)
    if (b0 === 100 && b1 >= 64 && b1 <= 127) return true;
    // 255.255.255.255/32 (Broadcast)
    if (parts.every((p) => p === 255)) return true;

    return false;
  }

  if (net.isIPv6(cleanIp)) {
    const lower = cleanIp.toLowerCase();
    // ::1 (Loopback)
    if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return true;
    // :: (Unspecified)
    if (lower === '::' || lower === '0:0:0:0:0:0:0:0') return true;
    // fe80::/10 (Link-local)
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) return true;
    // fc00::/7 (Unique local address / private)
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;

    return false;
  }

  return true;
}

/**
 * Validates that an external URL uses a safe protocol (http/https) and resolves only to public IPs.
 */
export async function validateExternalUrl(urlStr: string): Promise<{ valid: boolean; reason?: string; parsedUrl?: URL }> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { valid: false, reason: 'INVALID_URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'UNSUPPORTED_PROTOCOL' };
  }

  const hostname = parsed.hostname;
  if (!hostname || hostname.toLowerCase() === 'localhost') {
    return { valid: false, reason: 'BLOCKED_HOST' };
  }

  // If the hostname is already an IP address
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      return { valid: false, reason: 'PRIVATE_IP_BLOCKED' };
    }
    return { valid: true, parsedUrl: parsed };
  }

  // Resolve hostname via DNS
  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (!addresses || addresses.length === 0) {
      return { valid: false, reason: 'DNS_RESOLUTION_FAILED' };
    }

    for (const entry of addresses) {
      if (isPrivateIp(entry.address)) {
        return { valid: false, reason: 'RESOLVED_PRIVATE_IP_BLOCKED' };
      }
    }
  } catch (err: any) {
    return { valid: false, reason: err?.message || 'DNS_LOOKUP_ERROR' };
  }

  return { valid: true, parsedUrl: parsed };
}

/**
 * Safely fetches an external image into a Buffer with SSRF protection, size caps, and timeouts.
 */
export async function fetchExternalImageBuffer(
  urlStr: string,
  maxBytes = 10 * 1024 * 1024,
  timeoutMs = 10_000
): Promise<{ buffer: Buffer; mimeType?: string }> {
  let currentUrl = urlStr;
  let response: Response | null = null;

  for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
    const validation = await validateExternalUrl(currentUrl);
    if (!validation.valid) {
      throw new Error(`SSRF_CHECK_FAILED: ${validation.reason}`);
    }

    const res = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SaaSCommerceBot/1.0; +https://platform.example.com)',
        Accept: 'image/jpeg,image/png,image/webp,image/gif,*/*',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || redirectCount === 3) {
        throw new Error('SSRF_CHECK_FAILED: TOO_MANY_OR_INVALID_REDIRECTS');
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    response = res;
    break;
  }

  if (!response) {
    throw new Error('HTTP_FETCH_FAILED: No final response');
  }

  if (!response.ok) {
    throw new Error(`HTTP_FETCH_FAILED: Status ${response.status}`);
  }

  const contentLength = response.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new Error(`FILE_TOO_LARGE: Content-Length ${contentLength} exceeds ${maxBytes} bytes`);
  }

  if (!response.body) {
    throw new Error('EMPTY_RESPONSE_BODY');
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const reader = response.body.getReader();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.length;
      if (totalBytes > maxBytes) {
        reader.cancel();
        throw new Error(`FILE_TOO_LARGE: Exceeded maximum allowed size of ${maxBytes} bytes`);
      }
      chunks.push(Buffer.from(value));
    }
  }

  const mimeType = response.headers.get('content-type') || undefined;
  return { buffer: Buffer.concat(chunks), mimeType };
}
