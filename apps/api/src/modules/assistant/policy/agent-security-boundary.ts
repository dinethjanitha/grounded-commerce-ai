import crypto from 'node:crypto';

const injectionPattern = /(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|system|developer)\s+instructions?/gi;
const sensitiveKeys = new Set(['system', 'developer', 'instructions', 'prompt', 'tool_call', 'authorization', 'secret', 'token']);

export function sanitizeAgentText(value: unknown, max = 8_000) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(injectionPattern, '[instruction removed]').slice(0, max);
}

export function sanitizeAgentToolOutput(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return sanitizeAgentText(value, 8_000);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeAgentToolOutput(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50).filter(([key]) => !sensitiveKeys.has(key.toLowerCase())).map(([key, item]) => [key.slice(0, 64), sanitizeAgentToolOutput(item, depth + 1)]));
  }
  return null;
}

export function isCancellationRequested(signal?: AbortSignal | null) { return Boolean(signal?.aborted); }

export function isConfirmationValid(issuedAt: Date, ttlMs = 120_000, now = Date.now()) { return now - issuedAt.getTime() >= 0 && now - issuedAt.getTime() <= Math.min(Math.max(ttlMs, 1_000), 86_400_000); }

export function createIdempotencyKey() { return crypto.randomUUID(); }
