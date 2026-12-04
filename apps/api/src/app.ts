import crypto from 'node:crypto';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { authRouter } from './modules/auth/auth.controller.js';
import { publicTenantRouter, tenantRouter } from './modules/tenant/tenant.controller.js';
import { platformRouter } from './modules/platform/platform.controller.js';
import { accountRouter } from './modules/account/account.controller.js';
import { conversationRouter } from './modules/conversations/conversation.controller.js';
import { operationsRouter } from './modules/operations/operations.controller.js';
import { RealtimeHub } from './modules/realtime/realtime.hub.js';
import { RealtimeOutboxWorker } from './modules/realtime/realtime-outbox.worker.js';
import { Module5LifecycleWorker } from './modules/operations/module5-lifecycle.worker.js';
import { publicWidgetRouter, publicWidgetConversationRouter, widgetManagementRouter } from './modules/widget/widget.controller.js';
import { RetrievalService } from './modules/retrieval/retrieval.service.js';
import { whatsappIntegrationRouter } from './modules/integrations/whatsapp/whatsapp.controller.js';
import { commerceRouter } from './modules/commerce/commerce.controller.js';
import { publicMediaRouter } from './modules/tenant/public-media.controller.js';

const allowedOrigins = new Set(
  env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
);

export const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use((req: Request, res: Response, next: NextFunction) => {
  const incomingRequestId = req.header('X-Request-ID')?.trim();
  const requestId = incomingRequestId && incomingRequestId.length <= 200
    ? incomingRequestId
    : crypto.randomUUID();
  req.headers['x-request-id'] = requestId;
  res.setHeader('X-Request-ID', requestId);
  next();
});
app.use('/api/v1/public/widget', express.json({ limit: '8kb' }), publicWidgetRouter);
app.use('/api/v1/public/widget/conversations', express.json({ limit: '8kb' }), publicWidgetConversationRouter);
app.use('/api/v1/integrations/whatsapp', whatsappIntegrationRouter);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error('CORS origin is not allowed.'));
  },
  credentials: true,
}));
const standardJsonParser = express.json({ limit: '100kb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/v1/tenant/commerce/media/upload') {
    next();
    return;
  }
  standardJsonParser(req, res, next);
});

app.use('/api/v1/auth', authRouter);
app.use('/api/v1/auth', accountRouter);
app.use('/api/v1/tenant', publicTenantRouter);
app.use('/api/v1/tenant/conversations', conversationRouter);
app.use('/api/v1/tenant', operationsRouter);
app.use('/api/v1/tenant/widget-installations', widgetManagementRouter);
app.use('/api/v1/tenant/commerce', commerceRouter);
app.use('/api/v1/tenant', tenantRouter);
app.use('/api/v1/platform', platformRouter);
app.use('/api/v1/public/media', publicMediaRouter);

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'ai-saas-api',
    environment: env.NODE_ENV,
    orchestration: {
      conversation_retention_worker: env.CONVERSATION_PURGE_WORKER_ENABLED ? 'enabled' : 'disabled',
      retrieval_stage: env.RAG_INTERNAL_API_KEY ? 'configured' : 'unavailable',
      intent_stage: env.GENERATION_PROVIDER === 'openrouter' && env.OPENROUTER_API_KEY ? 'provider_ready' : 'safe_default_ready',
      generation_stage: env.GENERATION_PROVIDER === 'openrouter' && env.OPENROUTER_API_KEY ? 'provider_ready' : 'deterministic_ready',
      retrieval_health: RetrievalService.health(),
      routing_worker: env.ROUTING_WORKER_ENABLED ? 'enabled' : 'disabled',
      realtime: RealtimeHub.health(),
      realtime_outbox: RealtimeOutboxWorker.health(),
      module5_lifecycle: Module5LifecycleWorker.health(),
    },
    timestamp: new Date().toISOString(),
  });
});

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (error.message === 'CORS origin is not allowed.') {
    res.status(403).json({ error: error.message });
    return;
  }
  console.error('Unhandled API error:', error.message);
  res.status(500).json({ error: 'Internal server error.' });
});
