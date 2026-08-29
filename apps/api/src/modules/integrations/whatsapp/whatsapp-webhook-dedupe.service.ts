import crypto from 'node:crypto';
import Redis from 'ioredis';
import { env } from '../../../config/env.js';

const MAX_IDS_PER_WEBHOOK = 50;
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;
let client: Redis | null = null;

function redis() {
  if (!client) {
    client = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 250, commandTimeout: 250 });
    client.on('error', () => { /* The request path reports an explicit retryable failure. */ });
  }
  return client;
}

function key(id: string) {
  const digest = crypto.createHash('sha256').update(id, 'utf8').digest('hex');
  return `whatsapp:webhook:wamid:v1:${digest}`;
}

export type WhatsAppWebhookPayloadResult =
  | { ok: true; wamIds: string[] }
  | { ok: false; reason: 'invalid_payload' };

/** Extract only Meta message/status IDs. Customer content is deliberately ignored. */
export function extractWhatsAppMessageIds(payload: Buffer | string): WhatsAppWebhookPayloadResult {
  try {
    const value = JSON.parse(Buffer.isBuffer(payload) ? payload.toString('utf8') : payload) as Record<string, unknown>;
    if (!value || typeof value !== 'object' || !Array.isArray(value.entry)) return { ok: false, reason: 'invalid_payload' };
    const ids: string[] = [];
    for (const entry of value.entry.slice(0, 20)) {
      if (!entry || typeof entry !== 'object') continue;
      const changes = (entry as Record<string, unknown>).changes;
      if (!Array.isArray(changes)) continue;
      for (const change of changes.slice(0, 20)) {
        if (!change || typeof change !== 'object') continue;
        const changeValue = (change as Record<string, unknown>).value;
        if (!changeValue || typeof changeValue !== 'object') continue;
        for (const collectionName of ['messages', 'statuses']) {
          const collection = (changeValue as Record<string, unknown>)[collectionName];
          if (!Array.isArray(collection)) continue;
          for (const item of collection.slice(0, MAX_IDS_PER_WEBHOOK)) {
            const id = item && typeof item === 'object' ? (item as Record<string, unknown>).id : null;
            if (typeof id === 'string' && ID_PATTERN.test(id) && !ids.includes(id)) {
              ids.push(id);
              if (ids.length >= MAX_IDS_PER_WEBHOOK) return { ok: true, wamIds: ids };
            }
          }
        }
      }
    }
    return { ok: true, wamIds: ids };
  } catch {
    return { ok: false, reason: 'invalid_payload' };
  }
}

export type WhatsAppWebhookDedupeResult =
  | { ok: true; duplicate: boolean; wamIds: string[]; newWamIds: string[] }
  | { ok: false; reason: 'invalid_payload' | 'redis_unavailable' };

export async function dedupeWhatsAppWebhook(payload: Buffer | string): Promise<WhatsAppWebhookDedupeResult> {
  const extracted = extractWhatsAppMessageIds(payload);
  if (!extracted.ok) return { ok: false, reason: extracted.reason };
  if (extracted.wamIds.length === 0) return { ok: true, duplicate: false, wamIds: [], newWamIds: [] };
  try {
    const value = redis();
    if (value.status === 'wait') await value.connect();
    const keys = extracted.wamIds.map(key);
    const inserted = (await value.eval(
      "local result={}; for _,k in ipairs(KEYS) do if redis.call('SET',k,'1','EX',ARGV[1],'NX') then table.insert(result,1) else table.insert(result,0) end end; return result",
      keys.length,
      ...keys,
      String(env.WHATSAPP_WEBHOOK_DEDUPE_TTL_SECONDS),
    )) as number[];
    const newWamIds = extracted.wamIds.filter((_id, index) => Number(inserted[index]) === 1);
    return { ok: true, duplicate: newWamIds.length === 0, wamIds: extracted.wamIds, newWamIds };
  } catch {
    return { ok: false, reason: 'redis_unavailable' };
  }
}

export async function closeWhatsAppWebhookDedupe() {
  if (!client) return;
  const value = client;
  client = null;
  try { await value.quit(); } catch { value.disconnect(); }
}
