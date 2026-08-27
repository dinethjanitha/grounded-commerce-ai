const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const Redis = require('ioredis');
const { dedupeWhatsAppWebhook, closeWhatsAppWebhookDedupe } = require('../dist/modules/integrations/whatsapp/whatsapp-webhook-dedupe.service.js');

async function main() {
  const id = `wamid.module7_3_${crypto.randomUUID()}`;
  const payload = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ id }] } }] }] }));
  const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 500 });
  const key = `whatsapp:webhook:wamid:v1:${crypto.createHash('sha256').update(id).digest('hex')}`;
  try {
    if (redis.status === 'wait') await redis.connect();
    await redis.del(key);
    let started = performance.now();
    const first = await dedupeWhatsAppWebhook(payload);
    const firstMs = performance.now() - started;
    started = performance.now();
    const second = await dedupeWhatsAppWebhook(payload);
    const secondMs = performance.now() - started;
    assert.equal(first.ok, true);
    assert.equal(first.duplicate, false);
    assert.deepEqual(first.newWamIds, [id]);
    assert.equal(second.ok, true);
    assert.equal(second.duplicate, true);
    assert.deepEqual(second.newWamIds, []);
    assert.ok(firstMs < 500 && secondMs < 500, `Deduplication exceeded 500 ms (${firstMs.toFixed(1)} ms, ${secondMs.toFixed(1)} ms).`);
    console.log(`Module 7.3 live verification passed: first ${firstMs.toFixed(1)} ms, duplicate ${secondMs.toFixed(1)} ms.`);
  } finally {
    await redis.del(key).catch(() => undefined);
    redis.disconnect();
    await closeWhatsAppWebhookDedupe();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
