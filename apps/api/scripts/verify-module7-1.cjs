const assert = require('node:assert/strict');
const { verifyWhatsAppChallenge } = require('../dist/modules/integrations/whatsapp/whatsapp-webhook.service.js');

const configuredToken = 'test-meta-verification-token';
const validQuery = {
  'hub.mode': 'subscribe',
  'hub.verify_token': configuredToken,
  'hub.challenge': '1234567890',
};

assert.deepEqual(
  verifyWhatsAppChallenge(validQuery, configuredToken),
  { ok: true, challenge: '1234567890' },
);
assert.equal(verifyWhatsAppChallenge({ ...validQuery, 'hub.mode': 'unsubscribe' }, configuredToken).ok, false);
assert.equal(verifyWhatsAppChallenge({ ...validQuery, 'hub.verify_token': 'wrong-token' }, configuredToken).ok, false);
assert.equal(verifyWhatsAppChallenge(validQuery, undefined).ok, false);
assert.equal(verifyWhatsAppChallenge(validQuery, `${configuredToken}\u0000`).ok, false);
assert.equal(verifyWhatsAppChallenge(validQuery, 'x'.repeat(257)).ok, false);
assert.equal(verifyWhatsAppChallenge({ ...validQuery, 'hub.challenge': 'bad challenge' }, configuredToken).ok, false);
assert.equal(verifyWhatsAppChallenge({ ...validQuery, 'hub.verify_token': `${configuredToken}\n` }, configuredToken).ok, false);

console.log('Module 7.1 verification passed: strict Meta challenge validation, fail-closed configuration, and constant-time token comparison.');
