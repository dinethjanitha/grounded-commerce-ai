const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifyWhatsAppSignature } = require('../dist/modules/integrations/whatsapp/whatsapp-webhook.service.js');

const payload = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }), 'utf8');
const current = 'current-meta-app-secret-0123456789';
const previous = 'previous-meta-app-secret-0123456789';
const now = new Date('2026-08-27T00:00:00.000Z');
const activeExpiry = '2026-08-28T00:00:00.000Z';
const expiredExpiry = '2026-08-26T00:00:00.000Z';
const sign = (body, secret) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

assert.deepEqual(verifyWhatsAppSignature(payload, sign(payload, current), current), { ok: true, key: 'current' });
assert.deepEqual(verifyWhatsAppSignature(payload, sign(payload, previous), current, previous, activeExpiry, now), { ok: true, key: 'previous' });
assert.equal(verifyWhatsAppSignature(payload, sign(payload, previous), current).ok, false);
assert.equal(verifyWhatsAppSignature(payload, sign(payload, previous), current, previous, expiredExpiry, now).ok, false);
assert.equal(verifyWhatsAppSignature(payload, sign(payload, previous), current, previous, undefined, now).ok, false);
assert.equal(verifyWhatsAppSignature(Buffer.from(`${payload.toString()} `), sign(payload, current), current).ok, false);
assert.equal(verifyWhatsAppSignature(payload, 'sha256=not-a-digest', current).ok, false);
assert.equal(verifyWhatsAppSignature(payload, sign(payload, current), undefined).reason, 'not_configured');
assert.equal(verifyWhatsAppSignature(payload, sign(payload, current), current, current).key, 'current');
assert.equal(verifyWhatsAppSignature(payload, sign(payload, current), 'short').ok, false);

const controller = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/modules/integrations/whatsapp/whatsapp.controller.ts'), 'utf8');
assert.match(controller, /express\.raw\(\{ type: '\*\/\*', limit: '256kb' \}\)/);
assert.match(controller, /X-Hub-Signature-256/);

console.log('Module 7.2 verification passed: exact-byte HMAC validation, current/previous secret rotation, fail-closed configuration, and raw webhook capture.');
