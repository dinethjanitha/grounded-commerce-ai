import { assertDatabaseRoleIsRlsSafe } from '@ai-saas/shared';
import { createServer } from 'node:http';
import { app } from './app.js';
import { env } from './config/env.js';
import { EmailDeliveryWorker } from './modules/account/email-delivery.worker.js';
import { ConversationPurgeWorker } from './modules/conversations/conversation-purge.worker.js';
import { RoutingWorker } from './modules/operations/routing.worker.js';
import { RealtimeHub } from './modules/realtime/realtime.hub.js';
import { RealtimeOutboxWorker } from './modules/realtime/realtime-outbox.worker.js';
import { Module5LifecycleWorker } from './modules/operations/module5-lifecycle.worker.js';
import { ConversationCache } from './modules/conversations/conversation.cache.js';
import { closeDbClient } from '@ai-saas/shared';
import { closeWhatsAppWebhookDedupe } from './modules/integrations/whatsapp/whatsapp-webhook-dedupe.service.js';
import { HumanMessageService } from './modules/operations/human-message.service.js';
import { WhatsAppOutboundService } from './modules/integrations/whatsapp/whatsapp-outbound.service.js';
import { MediaProcessorWorker } from './modules/integrations/whatsapp/media-processor.worker.js';

HumanMessageService.registerAdapter({ channel: 'whatsapp', deliver: (request) => WhatsAppOutboundService.deliverHuman(request) });

async function startServer(): Promise<void> {
  await assertDatabaseRoleIsRlsSafe();
  EmailDeliveryWorker.start();
  ConversationPurgeWorker.start();
  RoutingWorker.start();
  const server=createServer(app);
  RealtimeHub.start(server);
  RealtimeOutboxWorker.start();
  Module5LifecycleWorker.start();
  MediaProcessorWorker.start();
  const shutdown=async()=>{EmailDeliveryWorker.stop();ConversationPurgeWorker.stop();RoutingWorker.stop();RealtimeOutboxWorker.stop();Module5LifecycleWorker.stop();MediaProcessorWorker.stop();await RealtimeHub.close();await ConversationCache.close();await closeWhatsAppWebhookDedupe();server.close(async()=>{await closeDbClient();process.exit(0);});setTimeout(()=>process.exit(1),10_000).unref();};
  process.once('SIGTERM',()=>void shutdown());process.once('SIGINT',()=>void shutdown());
  server.listen(env.PORT, () => {
    console.log(JSON.stringify({ component: 'assistant_pipeline', event: 'agent_runtime_config', runtime: env.AGENT_RUNTIME, shadow_enabled: env.AGENT_RUNTIME_SHADOW_ENABLED, shadow_sample_rate: env.AGENT_RUNTIME_SHADOW_SAMPLE_RATE }));
    console.log(`🚀 Node.js Backend API running on port ${env.PORT} [${env.NODE_ENV}]`);
    console.log(`🔗 Health Check: ${env.API_PUBLIC_URL}/health`);
  });
}

startServer().catch((error: Error) => {
  console.error('API startup failed:', error.message);
  process.exit(1);
});
