import { Request, Response, Router } from 'express';
import { env } from '../../../config/env.js';
import { publicWhatsAppWebhookRateLimiter } from '../../../middleware/rate-limiter.middleware.js';
import { verifyWhatsAppChallenge } from './whatsapp-webhook.service.js';

export const whatsappIntegrationRouter = Router();

whatsappIntegrationRouter.get('/webhook', publicWhatsAppWebhookRateLimiter, (req: Request, res: Response) => {
  const result = verifyWhatsAppChallenge(req.query, env.WHATSAPP_VERIFY_TOKEN);
  if (!result.ok) {
    res.status(403).json({ error: 'Webhook verification failed.' });
    return;
  }
  res.type('text/plain').status(200).send(result.challenge);
});
