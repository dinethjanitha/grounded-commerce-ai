import type { NextConfig } from 'next';

const development = process.env.NODE_ENV !== 'production';
function storageOrigin(value: string | undefined) {
  if (!value) return null;
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('OBJECT_STORAGE_PUBLIC_ORIGIN must use HTTP or HTTPS.');
  return parsed.origin;
}
const configuredStorageOrigin = storageOrigin(process.env.OBJECT_STORAGE_PUBLIC_ORIGIN);
const storageConnectSources = [...new Set([
  ...(development ? ['http://127.0.0.1:9000', 'http://localhost:9000'] : []),
  ...(configuredStorageOrigin ? [configuredStorageOrigin] : []),
])];
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ''} https://accounts.google.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  "font-src 'self' data:",
  `connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com${storageConnectSources.length ? ` ${storageConnectSources.join(' ')}` : ''}`,
  "frame-src https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: 'standalone',
  typedRoutes: true,
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        ...(development ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]),
      ],
    }];
  },
};

export default nextConfig;
