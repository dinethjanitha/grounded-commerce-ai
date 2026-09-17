import crypto from 'node:crypto';
import { withTenantContext } from '@ai-saas/shared';
import { WhatsAppMediaService } from './whatsapp-media.service.js';
import { AudioTranscriptionService } from '../../audio/audio-transcription.service.js';
import { ProductVisionService } from '../../vision/product-vision.service.js';
import { BankSlipVerificationService } from '../../commerce/bank-slip-verification.service.js';
import { ConversationService } from '../../conversations/conversation.service.js';
import { WhatsAppOutboundService } from './whatsapp-outbound.service.js';
import { RetrievalService } from '../../retrieval/retrieval.service.js';
import { diagnosticLog, diagnosticError } from '../../../utils/diagnostic-log.js';
import { MediaStorageService } from '../../tenant/media-storage.service.js';

const WORKER_ID = `media-worker-${crypto.randomBytes(4).toString('hex')}`;

export class MediaProcessorWorker {
  static async processBatch(batchSize = 5): Promise<number> {
    const { getDbClient } = await import('@ai-saas/shared');
    const sql = getDbClient();

    // 1. Claim available media processing jobs
    const claimedRows: any[] = await sql`
      SELECT * FROM claim_media_processing_job(${WORKER_ID}, ${batchSize})
    `;

    if (claimedRows.length === 0) return 0;

    for (const job of claimedRows) {
      const tenantId = job.tenant_id;
      const jobId = job.job_id;
      const attachmentId = job.media_attachment_id;

      try {
        await withTenantContext(tenantId, async (tx: any) => {
          // Fetch attachment & conversation details
          const [attachment] = await tx`
            SELECT m.*, c.whatsapp_connection_id, c.id AS conversation_id
            FROM conversation_media_attachments m
            JOIN conversations c ON c.id = m.conversation_id AND c.tenant_id = m.tenant_id
            WHERE m.tenant_id = ${tenantId} AND m.id = ${attachmentId}
          `;

          if (!attachment) {
            diagnosticLog('media_processor_attachment_missing', { jobId, attachmentId, tenantId });
            await tx`
              UPDATE media_processing_jobs
              SET status = 'failed',
                  error_details = ${tx.json({ code: 'ATTACHMENT_NOT_FOUND', message: 'Media attachment record not found.' })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${jobId}
            `;
            return;
          }

          if (!attachment.whatsapp_connection_id) {
            diagnosticLog('media_processor_connection_missing', { jobId, attachmentId, tenantId, conversationId: attachment.conversation_id });
            await tx`
              UPDATE media_processing_jobs
              SET status = 'failed',
                  error_details = ${tx.json({ code: 'WHATSAPP_CONNECTION_MISSING', message: 'WhatsApp connection not configured or missing on conversation.' })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${jobId}
            `;
            await tx`
              UPDATE conversation_media_attachments
              SET processing_status = 'failed',
                  extracted_data = ${tx.json({ error: 'WHATSAPP_CONNECTION_MISSING' })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
            `;
            return;
          }

          // 2. Securely download media from WhatsApp Meta Graph API
          const downloadResult = await WhatsAppMediaService.downloadMedia(
            tenantId,
            attachment.whatsapp_connection_id,
            attachment.whatsapp_media_id,
            attachment.media_type as 'image' | 'audio' | 'document'
          );

          const privateStoragePath = await MediaStorageService.storeConversationMedia(
            tenantId,
            attachmentId,
            downloadResult.buffer,
            downloadResult.mimeType,
          );

          // Update attachment file size and mime type
          await tx`
            UPDATE conversation_media_attachments
            SET mime_type = ${downloadResult.mimeType},
                storage_path = ${privateStoragePath},
                file_size = ${downloadResult.fileSize},
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
          `;

          // 3. Dispatch to specific multimodal subsystem
          if (attachment.media_type === 'audio') {
            // Audio Voice Note
            const transcriptionResult = await AudioTranscriptionService.transcribe(
              downloadResult.buffer,
              downloadResult.mimeType
            );

            if (transcriptionResult.transcript) {
              await tx`
                UPDATE conversation_media_attachments
                SET transcription = ${transcriptionResult.transcript},
                    processing_status = 'completed'
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;

              // Send transcribed message to conversation agent
              const formattedContent = `[Voice Note] ${transcriptionResult.transcript}`;
              const opId = crypto.randomUUID();
              await ConversationService.send(
                tenantId,
                attachment.conversation_id,
                { userId: '', role: 'customer', requestId: opId },
                { operation_id: opId, content: formattedContent },
                { prepare: RetrievalService.prepare }
              );

              // Deliver outbound reply
              await this.deliverLastAssistantMessage(tenantId, attachment.conversation_id);
            } else {
              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    extracted_data = ${tx.json({ error: 'INAUDIBLE_VOICE_NOTE' })}
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            }
          } else if (attachment.media_type === 'image' || attachment.media_type === 'document') {
            // Image or Document
            const caption = attachment.extracted_data?.caption as string | undefined;
            const extraction = await ProductVisionService.classifyAndExtract(
              downloadResult.buffer,
              downloadResult.mimeType,
              caption
            );

            await tx`
              UPDATE conversation_media_attachments
              SET extracted_data = ${tx.json(extraction)}
              WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
            `;

            if (extraction.is_bank_slip) {
              // Bank Slip Processing
              const slipData = await BankSlipVerificationService.extractSlipData(
                downloadResult.buffer,
                downloadResult.mimeType
              );

              const verificationResult = await BankSlipVerificationService.verifySlip(
                tenantId,
                attachment.conversation_id,
                attachmentId,
                slipData
              );

              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    extracted_data = ${tx.json({ slipData, verificationResult })}
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;

              // Post verification message directly to customer on WhatsApp
              const sendOpId = crypto.randomUUID();
              const sent = await ConversationService.send(
                tenantId,
                attachment.conversation_id,
                { userId: '', role: 'assistant', requestId: sendOpId },
                { operation_id: sendOpId, content: verificationResult.messageToCustomer }
              );

              if (sent) {
                await this.deliverLastAssistantMessage(tenantId, attachment.conversation_id);
              }
            } else if (extraction.is_product && extraction.search_queries.length > 0) {
              // Product Vision: Query Catalog & Cross-Verify
              const query = extraction.search_queries[0];
              const requestId = crypto.randomUUID();
              let candidates: any[] = [];
              try {
                const retrievalResult = await RetrievalService.search(tenantId, { query, limit: 3 }, requestId);
                candidates = ((retrievalResult as any)?.results || []).map((item: any) => ({
                  id: item.knowledge_item_id || item.id,
                  name: item.title || item.name,
                  sku: item.metadata?.sku || null,
                  description: item.content || item.summary,
                }));
              } catch (e) {
                diagnosticLog('product_vision_retrieval_failed', { query, ...diagnosticError(e) });
              }

              const verification = await ProductVisionService.crossVerify(
                downloadResult.buffer,
                downloadResult.mimeType,
                candidates
              );

              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    extracted_data = ${tx.json({ extraction, verification })}
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;

              // Send customer product inquiry into AgentOrchestrator
              const promptQuery = caption || `What is the price and details of this ${extraction.product_name || extraction.brand || 'item'}?`;
              const queryContent = `[Photo Query: ${extraction.product_name || 'Product'}] ${promptQuery}`;
              const opId = crypto.randomUUID();

              await ConversationService.send(
                tenantId,
                attachment.conversation_id,
                { userId: '', role: 'customer', requestId: opId },
                { operation_id: opId, content: queryContent },
                { prepare: RetrievalService.prepare }
              );

              await this.deliverLastAssistantMessage(tenantId, attachment.conversation_id);
            } else {
              // Non-product, non-slip image
              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed'
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            }
          }

          // Mark job completed
          await tx`
            UPDATE media_processing_jobs
            SET status = 'completed',
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${jobId}
          `;
        });
      } catch (err: any) {
        diagnosticLog('media_processor_job_failed', { jobId, error: err?.message, ...diagnosticError(err) });
        await withTenantContext(tenantId, async (tx: any) => {
          await tx`
            UPDATE media_processing_jobs
            SET status = 'failed',
                error_details = ${tx.json({ message: err?.message, stack: err?.stack })},
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${jobId}
          `;
          await tx`
            UPDATE conversation_media_attachments
            SET processing_status = 'failed',
                extracted_data = ${tx.json({ error: err?.message })},
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
          `;
        });
      }
    }

    return claimedRows.length;
  }

  private static async deliverLastAssistantMessage(tenantId: string, conversationId: string) {
    try {
      const messages = await ConversationService.messages(tenantId, conversationId, { limit: 3 });
      const assistant = messages.messages.filter((item: any) => item.role === 'assistant').at(-1) as any;
      if (assistant) {
        const rows: any[] = await withTenantContext(tenantId, (sql: any) =>
          sql`SELECT id FROM whatsapp_outbound_deliveries WHERE tenant_id=${tenantId} AND message_id=${assistant.id} ORDER BY step_order ASC, id ASC`
        );
        for (const row of rows) {
          await WhatsAppOutboundService.deliver(tenantId, row.id);
        }
      }
    } catch (err) {
      diagnosticLog('deliver_last_assistant_message_failed', { ...diagnosticError(err) });
    }
  }

  private static timer: NodeJS.Timeout | null = null;
  private static isRunning = false;

  static start(pollIntervalMs = 5000) {
    if (this.timer) return;
    const tick = () => {
      if (this.isRunning) return;
      this.isRunning = true;
      this.processBatch()
        .catch((err) => diagnosticLog('media_worker_poll_error', { ...diagnosticError(err) }))
        .finally(() => { this.isRunning = false; });
    };
    tick();
    this.timer = setInterval(tick, pollIntervalMs);
    this.timer.unref();
  }

  static stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
