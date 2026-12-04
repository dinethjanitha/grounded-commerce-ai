import type { NextConfig } from 'next';

const development = process.env.NODE_ENV !== 'production';
function storageOrigin(value: string | undefined) {
  if (!value) return null;
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('OBJECT_STORAGE_PUBLIC_ORIGIN must use HTTP or HTTPS.');
  return parsed.origin;
}
function realtimeOrigin(value: string | undefined) {
  if (!value) return null;
  const parsed = new URL(value);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) throw new Error('REALTIME_PUBLIC_ORIGIN must use HTTP, HTTPS, WS, or WSS.');
  if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
  if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
  return parsed.origin;
}
function apiOrigin(value: string | undefined) {
  if (!value) return null;
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('API_PUBLIC_URL/API_INTERNAL_URL must use HTTP or HTTPS.');
  return parsed.origin;
}
const configuredStorageOrigin = storageOrigin(process.env.OBJECT_STORAGE_PUBLIC_ORIGIN);
const configuredRealtimeOrigin = realtimeOrigin(process.env.REALTIME_PUBLIC_ORIGIN);
const configuredApiOrigin = apiOrigin(process.env.API_PUBLIC_URL) || apiOrigin(process.env.API_INTERNAL_URL);
const storageConnectSources = [...new Set([
  ...(development ? ['http://127.0.0.1:9000', 'http://localhost:9000'] : []),
  ...(configuredStorageOrigin ? [configuredStorageOrigin] : []),
])];
const realtimeConnectSources = [...new Set([
  ...(development ? ['ws://127.0.0.1:4000', 'ws://localhost:4000'] : []),
  ...(configuredRealtimeOrigin ? [configuredRealtimeOrigin] : []),
])];
const imageSources = [...new Set([
  "'self'",
  'data:',
  'blob:',
  'https:',
  ...(development ? ['http://127.0.0.1:4000', 'http://localhost:4000'] : []),
  ...(configuredApiOrigin ? [configuredApiOrigin] : []),
])];
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ''} https://accounts.google.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${imageSources.join(' ')}`,
  "font-src 'self' data:",
  `connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com${storageConnectSources.length ? ` ${storageConnectSources.join(' ')}` : ''}${realtimeConnectSources.length ? ` ${realtimeConnectSources.join(' ')}` : ''}`,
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
