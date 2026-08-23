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
