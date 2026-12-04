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
        const attachment = await withTenantContext(tenantId, async (tx: any) => {
          const [row] = await tx`
            SELECT m.*, c.whatsapp_connection_id, c.id AS conversation_id
            FROM conversation_media_attachments m
            JOIN conversations c ON c.id = m.conversation_id AND c.tenant_id = m.tenant_id
            WHERE m.tenant_id = ${tenantId} AND m.id = ${attachmentId}
          `;
          return row || null;
        });

        if (!attachment) {
          diagnosticLog('media_processor_attachment_missing', { jobId, attachmentId, tenantId });
          await withTenantContext(tenantId, async (tx: any) => {
            await tx`
              UPDATE media_processing_jobs
              SET status = 'failed',
                  error_details = ${tx.json({ code: 'ATTACHMENT_NOT_FOUND', message: 'Media attachment record not found.' })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${jobId}
            `;
          });
          continue;
        }

        if (!attachment.whatsapp_connection_id) {
          diagnosticLog('media_processor_connection_missing', { jobId, attachmentId, tenantId, conversationId: attachment.conversation_id });
          await withTenantContext(tenantId, async (tx: any) => {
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
          });
          continue;
        }

        // Download media and write to private storage outside any DB transaction.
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

        await withTenantContext(tenantId, async (tx: any) => {
          await tx`
            UPDATE conversation_media_attachments
            SET mime_type = ${downloadResult.mimeType},
                storage_path = ${privateStoragePath},
                file_size = ${downloadResult.fileSize},
                processing_status = 'processing',
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
          `;
        });

        // Dispatch to specific multimodal subsystem outside DB transactions.
        if (attachment.media_type === 'audio') {
          const transcriptionResult = await AudioTranscriptionService.transcribe(
            downloadResult.buffer,
            downloadResult.mimeType
          );

          if (transcriptionResult.transcript) {
            await withTenantContext(tenantId, async (tx: any) => {
              await tx`
                UPDATE conversation_media_attachments
                SET transcription = ${transcriptionResult.transcript},
                    processing_status = 'completed',
                    updated_at = CURRENT_TIMESTAMP
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            });

            const formattedContent = `[Voice Note] ${transcriptionResult.transcript}`;
            const opId = crypto.randomUUID();
            await ConversationService.send(
              tenantId,
              attachment.conversation_id,
              { userId: '', role: 'customer', requestId: opId },
              { operation_id: opId, content: formattedContent },
              { prepare: RetrievalService.prepare }
            );

            await this.deliverLastAssistantMessage(tenantId, attachment.conversation_id);
          } else {
            await withTenantContext(tenantId, async (tx: any) => {
              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    extracted_data = ${tx.json({ error: 'INAUDIBLE_VOICE_NOTE' })},
                    updated_at = CURRENT_TIMESTAMP
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            });
          }
        } else if (attachment.media_type === 'image' || attachment.media_type === 'document') {
          const caption = attachment.extracted_data?.caption as string | undefined;
          const extraction = await ProductVisionService.classifyAndExtract(
            downloadResult.buffer,
            downloadResult.mimeType,
            caption
          );

          await withTenantContext(tenantId, async (tx: any) => {
            await tx`
              UPDATE conversation_media_attachments
              SET extracted_data = ${tx.json(extraction)},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
            `;
          });

          if (extraction.is_bank_slip) {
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

            await withTenantContext(tenantId, async (tx: any) => {
              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    extracted_data = ${tx.json({ slipData, verificationResult })},
                    updated_at = CURRENT_TIMESTAMP
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            });

            const sendOpId = crypto.randomUUID();
            const sent = await ConversationService.recordAssistantMessage(
              tenantId,
              attachment.conversation_id,
              { userId: '', role: 'assistant', requestId: sendOpId },
              sendOpId,
              verificationResult.messageToCustomer
            );

            if (sent && !sent.duplicate) {
              await this.deliverLastAssistantMessage(tenantId, attachment.conversation_id);
            }
          } else if (extraction.is_product && extraction.search_queries.length > 0) {
            const query = extraction.search_queries[0];
            const requestId = crypto.randomUUID();
            let candidates: any[] = [];
            try {
              const retrievalResult = await RetrievalService.search(tenantId, { query, limit: 3 }, requestId);
              candidates = ((retrievalResult as any)?.results || []).map((item: any) => ({
                id: item.knowledge_item_id || item.id,
                name: item.title || item.name,
                sku: item.metadata?.sku || item.product?.sku || null,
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

            await withTenantContext(tenantId, async (tx: any) => {
              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    extracted_data = ${tx.json({ extraction, verification })},
                    updated_at = CURRENT_TIMESTAMP
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            });

            if (verification.match_type !== 'non_product') {
              const matchedCandidate = verification.matched_id
                ? candidates.find((candidate) => candidate.id === verification.matched_id)
                : null;
              const productLabel = matchedCandidate
                ? `${matchedCandidate.name}${matchedCandidate.sku ? ` (${matchedCandidate.sku})` : ''}`
                : (extraction.product_name || extraction.brand || 'Product');
              const promptQuery = caption
                || (verification.match_type === 'exact' && matchedCandidate
                  ? `What is the price and details of ${productLabel}?`
                  : `What is the price and details of this ${productLabel}?`);
              const queryContent = `[Photo Query: ${productLabel}] ${promptQuery}`;
              const opId = crypto.randomUUID();

              await ConversationService.send(
                tenantId,
                attachment.conversation_id,
                { userId: '', role: 'customer', requestId: opId },
                { operation_id: opId, content: queryContent },
                { prepare: RetrievalService.prepare }
              );

              await this.deliverLastAssistantMessage(tenantId, attachment.conversation_id);
            }
          } else {
            await withTenantContext(tenantId, async (tx: any) => {
              await tx`
                UPDATE conversation_media_attachments
                SET processing_status = 'completed',
                    updated_at = CURRENT_TIMESTAMP
                WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
              `;
            });
          }
        }

        await withTenantContext(tenantId, async (tx: any) => {
          await tx`
            UPDATE media_processing_jobs
            SET status = 'completed',
                lock_token = NULL,
                worker_id = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${jobId}
          `;
        });
      } catch (err: any) {
        const safeMessage = String(err?.message || 'MEDIA_PROCESSING_FAILED').slice(0, 300);
        const attempts = Number(job.attempts || 1);
        const canRetry = attempts < 3;
        diagnosticLog('media_processor_job_failed', { jobId, attempts, canRetry, ...diagnosticError(err) });
        await withTenantContext(tenantId, async (tx: any) => {
          if (canRetry) {
            const backoffSeconds = Math.min(300, attempts * 30);
            await tx`
              UPDATE media_processing_jobs
              SET status = 'queued',
                  worker_id = NULL,
                  lock_token = NULL,
                  locked_at = NULL,
                  heartbeat_at = NULL,
                  available_at = CURRENT_TIMESTAMP + (${backoffSeconds} * INTERVAL '1 second'),
                  error_details = ${tx.json({ code: 'RETRY_SCHEDULED', message: safeMessage })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${jobId}
            `;
            await tx`
              UPDATE conversation_media_attachments
              SET processing_status = 'queued',
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
            `;
          } else {
            await tx`
              UPDATE media_processing_jobs
              SET status = 'failed',
                  worker_id = NULL,
                  lock_token = NULL,
                  error_details = ${tx.json({ code: 'MEDIA_PROCESSING_FAILED', message: safeMessage })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${jobId}
            `;
            await tx`
              UPDATE conversation_media_attachments
              SET processing_status = 'failed',
                  extracted_data = ${tx.json({ error: safeMessage })},
                  updated_at = CURRENT_TIMESTAMP
              WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
            `;
          }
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
