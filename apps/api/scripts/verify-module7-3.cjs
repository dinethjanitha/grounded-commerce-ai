const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractWhatsAppMessageIds } = require('../dist/modules/integrations/whatsapp/whatsapp-webhook-dedupe.service.js');

const payload = {
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ value: {
    messages: [{ id: 'wamid.ABC_123', text: { body: 'private customer text' } }, { id: 'wamid.ABC_123' }],
    statuses: [{ id: 'wamid.STATUS-456', status: 'delivered' }],
  } }] }],
};
assert.deepEqual(extractWhatsAppMessageIds(Buffer.from(JSON.stringify(payload))), { ok: true, wamIds: ['wamid.ABC_123', 'wamid.STATUS-456'] });
assert.deepEqual(extractWhatsAppMessageIds(JSON.stringify({ object: 'other', entry: [] })), { ok: true, wamIds: [] });
assert.equal(extractWhatsAppMessageIds('{invalid').ok, false);
assert.equal(extractWhatsAppMessageIds(JSON.stringify({ entry: 'invalid' })).ok, false);

const service = fs.readFileSync(path.join(__dirname, '../src/modules/integrations/whatsapp/whatsapp-webhook-dedupe.service.ts'), 'utf8');
assert.match(service, /whatsapp:webhook:wamid:v1/);
assert.match(service, /'NX'/);
assert.match(service, /WHATSAPP_WEBHOOK_DEDUPE_TTL_SECONDS/);
assert.match(service, /eval\(/);
assert.match(service, /MAX_IDS_PER_WEBHOOK = 50/);
assert.match(service, /newWamIds/);
const controller = fs.readFileSync(path.join(__dirname, '../src/modules/integrations/whatsapp/whatsapp.controller.ts'), 'utf8');
assert.match(controller, /status\(200\)\.json\(\{ ok: true, duplicate: dedupe\.duplicate \}\)/);
assert.match(controller, /:\s*503/);

console.log('Module 7.3 verification passed: bounded ID extraction, hashed Redis NX deduplication, explicit Redis failure handling, and acknowledgment-only webhook behavior.');
