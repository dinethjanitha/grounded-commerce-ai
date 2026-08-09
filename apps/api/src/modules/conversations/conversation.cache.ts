import Redis from 'ioredis';
import { env } from '../../config/env.js';
import { decryptConversationValue, encryptConversationValue } from './conversation.crypto.js';

let client: Redis | null = null;
function redis() {
  if (!client) { client = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false }); client.on('error',()=>{ /* Rebuildable cache remains degraded until Redis recovers. */ }); }
  return client;
}
function key(tenantId: string, conversationId: string) { return `conversation:v1:${tenantId}:${conversationId}:context`; }
function lockKey(tenantId: string, conversationId: string) { return `conversation:v1:${tenantId}:${conversationId}:generation`; }

async function connected() {
  const value = redis();
  if (value.status === 'wait') await value.connect();
  return value;
}

export class ConversationCache {
  static async get<T>(tenantId: string, conversationId: string): Promise<T | null> {
    try {
      const value = await (await connected()).get(key(tenantId, conversationId));
      return value ? JSON.parse(decryptConversationValue(value)) as T : null;
    } catch { return null; }
  }
  static async set(tenantId: string, conversationId: string, value: unknown) {
    try { await (await connected()).set(key(tenantId, conversationId), encryptConversationValue(JSON.stringify(value)), 'EX', env.CONVERSATION_CACHE_TTL_SECONDS); } catch { /* PostgreSQL remains authoritative. */ }
  }
  static async invalidate(tenantId: string, conversationId: string) {
    try { await (await connected()).del(key(tenantId, conversationId), lockKey(tenantId, conversationId)); } catch { /* Rebuild on next read. */ }
  }
  static async assistLock(tenantId: string, conversationId: string, operationId: string) {
    try { await (await connected()).set(lockKey(tenantId, conversationId), operationId, 'EX', env.CONVERSATION_GENERATION_STALE_SECONDS, 'NX'); } catch { /* Database lock is authoritative. */ }
  }
  static async close() {
    if (!client) return;
    const value = client; client = null;
    try { await value.quit(); } catch { value.disconnect(); }
  }
}
