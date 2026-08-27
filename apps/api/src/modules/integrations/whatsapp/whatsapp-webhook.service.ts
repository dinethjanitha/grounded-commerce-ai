import crypto from 'node:crypto';
import { z } from 'zod';

const visibleValue = z.string()
  .min(1)
  .max(256)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Value contains control characters.');

export const whatsappVerificationQuerySchema = z.object({
  'hub.mode': z.literal('subscribe'),
  'hub.verify_token': visibleValue,
  'hub.challenge': z.string()
    .regex(/^[A-Za-z0-9._~-]{1,256}$/, 'Challenge has an invalid format.'),
}).strict();

export type WhatsAppVerificationQuery = z.infer<typeof whatsappVerificationQuerySchema>;

const signatureSchema = z.string().regex(/^sha256=[0-9a-f]{64}$/i);

function usableSecret(value: string | undefined): value is string {
  return Boolean(value && value.length >= 16 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value));
}

export type WhatsAppSignatureResult =
  | { ok: true; key: 'current' | 'previous' }
  | { ok: false; reason: 'invalid_signature' | 'not_configured' | 'mismatch' };

/** Verify Meta's HMAC over the exact request bytes. The previous secret is
 * accepted only during a bounded rotation window and is never exposed. */
export function verifyWhatsAppSignature(
  payload: Buffer | string,
  signatureHeader: unknown,
  currentSecret: string | undefined,
  previousSecret?: string,
  previousSecretExpiresAt?: string,
  now = new Date(),
): WhatsAppSignatureResult {
  if (!usableSecret(currentSecret)) return { ok: false, reason: 'not_configured' };
  if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return { ok: false, reason: 'invalid_signature' };
  const parsed = signatureSchema.safeParse(signatureHeader);
  if (!parsed.success) return { ok: false, reason: 'invalid_signature' };
  const provided = Buffer.from(parsed.data.slice('sha256='.length), 'hex');
  const candidates: Array<{ key: 'current' | 'previous'; secret: string }> = [{ key: 'current', secret: currentSecret }];
  const previousExpiry = previousSecretExpiresAt ? new Date(previousSecretExpiresAt) : null;
  const previousActive = previousExpiry && !Number.isNaN(previousExpiry.getTime()) && previousExpiry.getTime() > now.getTime();
  if (usableSecret(previousSecret) && previousSecret !== currentSecret && previousActive) candidates.push({ key: 'previous', secret: previousSecret });
  for (const candidate of candidates) {
    const expected = crypto.createHmac('sha256', candidate.secret).update(payload).digest();
    if (expected.length === provided.length && crypto.timingSafeEqual(expected, provided)) return { ok: true, key: candidate.key };
  }
  return { ok: false, reason: 'mismatch' };
}

/**
 * Meta's verification handshake is deliberately isolated from message delivery.
 * A missing token or mismatch fails closed and never reveals configuration state.
 */
export function verifyWhatsAppChallenge(
  query: unknown,
  configuredToken: string | undefined,
): { ok: true; challenge: string } | { ok: false; reason: 'invalid_query' | 'not_configured' | 'mismatch' } {
  const parsed = whatsappVerificationQuerySchema.safeParse(query);
  if (!parsed.success) return { ok: false, reason: 'invalid_query' };
  if (!configuredToken || configuredToken.length === 0 || configuredToken.length > 256 || /[\u0000-\u001f\u007f]/.test(configuredToken)) {
    return { ok: false, reason: 'not_configured' };
  }

  const expected = Buffer.from(configuredToken, 'utf8');
  const provided = Buffer.from(parsed.data['hub.verify_token'], 'utf8');
  const sameLength = expected.length === provided.length;
  const comparison = crypto.timingSafeEqual(
    expected,
    sameLength ? provided : Buffer.alloc(expected.length),
  );
  if (!sameLength || !comparison) return { ok: false, reason: 'mismatch' };
  return { ok: true, challenge: parsed.data['hub.challenge'] };
}
