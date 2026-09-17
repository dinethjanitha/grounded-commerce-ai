import crypto from 'node:crypto';
import { ConversationService } from '../../conversations/conversation.service.js';
import { WhatsAppOutboundService } from './whatsapp-outbound.service.js';
import { WhatsAppConnectionService } from './whatsapp-connection.service.js';
import { RetrievalService } from '../../retrieval/retrieval.service.js';
import { MediaQueueService } from './media-queue.service.js';
import { MediaProcessorWorker } from './media-processor.worker.js';
import { diagnosticLog, diagnosticError } from '../../../utils/diagnostic-log.js';

function operationId(id: string) { return crypto.createHash('sha256').update(`whatsapp:${id}`).digest('hex').slice(0, 32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5'); }

export class WhatsAppInboundService {
  static async process(payload: unknown, requestId: string) {
    const root = payload as any;
    for (const entry of Array.isArray(root?.entry) ? root.entry.slice(0, 10) : []) {
      for (const change of Array.isArray(entry?.changes) ? entry.changes.slice(0, 10) : []) {
        const value = change?.value;
        const phoneNumberId = value?.metadata?.phone_number_id;
        if (typeof phoneNumberId !== 'string' || phoneNumberId.length > 128) continue;
        const route = await WhatsAppConnectionService.routeByPhoneNumber(phoneNumberId);
        if (!route) continue;
        for (const message of Array.isArray(value?.messages) ? value.messages.slice(0, 20) : []) {
          const wamId = typeof message?.id === 'string' ? message.id : null;
          const from = typeof message?.from === 'string' ? message.from : null;
          const type = typeof message?.type === 'string' ? message.type : 'text';
          if (!wamId || !from) continue;

          const contactName = typeof value?.contacts?.[0]?.profile?.name === 'string' ? value.contacts[0].profile.name.slice(0, 255) : null;
          const conversation = await ConversationService.createWhatsApp(route.tenantId, route.connectionId, from, contactName, 'en', requestId);

          // Proactively send typing indicator & mark incoming message as read
          await WhatsAppOutboundService.sendTypingIndicator(route.tenantId, route.connectionId, wamId).catch(() => false);

          if (type === 'text') {
            const text = typeof message?.text?.body === 'string' ? message.text.body.trim().slice(0, 4000) : '';
            if (!text) continue;
            await ConversationService.send(route.tenantId, conversation.id, { userId: '', role: 'customer', requestId }, { operation_id: operationId(wamId), content: text }, { prepare: RetrievalService.prepare });
            const messages = await ConversationService.messages(route.tenantId, conversation.id, { limit: 5 });
            const assistant = messages.messages.filter((item: any) => item.role === 'assistant').at(-1) as any;
            if (assistant) {
              const { withTenantContext } = await import('@ai-saas/shared');
              const rows: any[] = await withTenantContext(route.tenantId, (sql: any) =>
                sql`SELECT id FROM whatsapp_outbound_deliveries WHERE tenant_id=${route.tenantId} AND message_id=${assistant.id} ORDER BY step_order ASC, id ASC`
              );
              for (const row of rows) {
                await WhatsAppOutboundService.deliver(route.tenantId, row.id);
              }
            }
          } else if (type === 'image' || type === 'audio' || type === 'voice' || type === 'document') {
            const mediaObj = message[type === 'voice' ? 'voice' : type] || message.audio || message.image || message.document;
            const mediaId = typeof mediaObj?.id === 'string' ? mediaObj.id : null;
            if (!mediaId) continue;

            const mediaType = (type === 'voice' || type === 'audio') ? 'audio' : (type === 'document' ? 'document' : 'image');
            const mimeType = typeof mediaObj?.mime_type === 'string' ? mediaObj.mime_type : (mediaType === 'audio' ? 'audio/ogg' : 'image/jpeg');
            const caption = typeof mediaObj?.caption === 'string' ? mediaObj.caption.trim().slice(0, 1000) : null;
            const mediaOperationId = operationId(wamId);
            const sourceMessageId = await ConversationService.recordMediaMessage(
              route.tenantId,
              conversation.id,
              { userId: '', role: 'customer', requestId },
              mediaOperationId,
              caption || `[${mediaType} received]`,
            );

            await MediaQueueService.enqueue({
              tenantId: route.tenantId,
              conversationId: conversation.id,
              messageId: sourceMessageId,
              whatsappMediaId: mediaId,
              mediaType,
              mimeType,
              caption,
            });

            // Trigger background processing asynchronously
            void MediaProcessorWorker.processBatch().catch((err: any) => {
              diagnosticLog('media_worker_trigger_error', { ...diagnosticError(err) });
            });
          }
        }
      }
    }
  }
}
