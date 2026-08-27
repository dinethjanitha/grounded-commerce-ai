import express, { Request, Response, Router } from 'express';
import { env } from '../../../config/env.js';
import { publicWhatsAppWebhookRateLimiter } from '../../../middleware/rate-limiter.middleware.js';
import { verifyWhatsAppChallenge, verifyWhatsAppSignature } from './whatsapp-webhook.service.js';
import { dedupeWhatsAppWebhook } from './whatsapp-webhook-dedupe.service.js';
import { diagnosticLog } from '../../../utils/diagnostic-log.js';
import { WhatsAppConnectionService } from './whatsapp-connection.service.js';

export const whatsappIntegrationRouter = Router();

whatsappIntegrationRouter.get('/webhook', publicWhatsAppWebhookRateLimiter, (req: Request, res: Response) => {
  const result = verifyWhatsAppChallenge(req.query, env.WHATSAPP_VERIFY_TOKEN);
  if (!result.ok) {
    res.status(403).json({ error: 'Webhook verification failed.' });
    return;
  }
  res.type('text/plain').status(200).send(result.challenge);
});

// Keep the raw bytes intact for HMAC verification. Message parsing and
// asynchronous processing are intentionally deferred to Task 7.4.
whatsappIntegrationRouter.post('/webhook', publicWhatsAppWebhookRateLimiter, express.raw({ type: '*/*', limit: '256kb' }), async (req: Request, res: Response) => {
  const started = performance.now();
  const result = verifyWhatsAppSignature(req.body as Buffer, req.header('X-Hub-Signature-256'), env.WHATSAPP_APP_SECRET, env.WHATSAPP_APP_SECRET_PREVIOUS, env.WHATSAPP_APP_SECRET_PREVIOUS_EXPIRES_AT);
  if (!result.ok) {
    res.status(403).json({ error: 'Webhook signature validation failed.' });
    return;
  }
  const dedupe = await dedupeWhatsAppWebhook(req.body as Buffer);
  if (!dedupe.ok) {
    res.status(dedupe.reason === 'invalid_payload' ? 400 : 503).json({ error: dedupe.reason === 'invalid_payload' ? 'Webhook payload is invalid.' : 'Webhook is temporarily unavailable. Retry safely.' });
    return;
  }
  // Resolve the tenant from Meta's destination phone number. Message
  // processing is intentionally deferred; unknown numbers fail closed.
  let routing: { tenantId: string; connectionId: string } | null = null;
  try {
    const parsed = JSON.parse((req.body as Buffer).toString('utf8')) as any;
    const phoneNumberId = parsed?.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id;
    if (typeof phoneNumberId === 'string' && phoneNumberId.length <= 128) routing = await WhatsAppConnectionService.routeByPhoneNumber(phoneNumberId);
  } catch { /* signature and dedupe already succeeded; acknowledge malformed routing safely */ }
  if (!routing) {
    diagnosticLog('whatsapp_webhook_unroutable', { request_id: String(req.header('X-Request-ID') || ''), duplicate: dedupe.duplicate });
    res.status(200).json({ ok: true, duplicate: dedupe.duplicate, routed: false });
    return;
  }
  diagnosticLog('whatsapp_webhook_acknowledged', { request_id: String(req.header('X-Request-ID') || ''), wam_id_count: dedupe.wamIds.length, new_wam_id_count: dedupe.newWamIds.length, duplicate: dedupe.duplicate, duration_ms: Math.round(performance.now() - started) });
  res.status(200).json({ ok: true, duplicate: dedupe.duplicate, routed: true });
});
