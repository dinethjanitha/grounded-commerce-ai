import { withTenantContext } from '@ai-saas/shared';

export interface EnqueueMediaJobInput {
  tenantId: string;
  conversationId: string;
  messageId?: string | null;
  whatsappMediaId: string;
  mediaType: 'image' | 'audio' | 'document';
  mimeType: string;
  fileSize?: number;
  caption?: string | null;
}

export class MediaQueueService {
  static async enqueue(input: EnqueueMediaJobInput) {
    return withTenantContext(input.tenantId, async (sql: any) => {
      // 1. Check if media already exists (idempotency by whatsapp_media_id)
      const existing = await sql`
        SELECT m.id AS media_id, j.id AS job_id, j.status AS job_status
        FROM conversation_media_attachments m
        LEFT JOIN media_processing_jobs j ON j.media_attachment_id = m.id AND j.tenant_id = m.tenant_id
        WHERE m.tenant_id = ${input.tenantId} AND m.whatsapp_media_id = ${input.whatsappMediaId}
      `;

      if (existing.length > 0) {
        return {
          mediaAttachmentId: existing[0].media_id,
          jobId: existing[0].job_id,
          status: existing[0].job_status || 'queued',
          duplicate: true,
        };
      }

      // Determine initial job type
      const jobType =
        input.mediaType === 'audio'
          ? 'audio_transcription'
          : 'product_vision'; // Images default to product_vision, which delegates to slip_verification if slip is detected

      const initialData: Record<string, unknown> = {};
      if (input.caption) initialData.caption = input.caption;

      // 2. Insert into conversation_media_attachments
      const [attachment] = await sql`
        INSERT INTO conversation_media_attachments (
          tenant_id, conversation_id, message_id, media_type,
          mime_type, file_size, whatsapp_media_id, extracted_data, processing_status
        ) VALUES (
          ${input.tenantId}, ${input.conversationId}, ${input.messageId || null}, ${input.mediaType},
          ${input.mimeType}, ${input.fileSize || 0}, ${input.whatsappMediaId}, ${sql.json(initialData)}, 'queued'
        ) RETURNING id
      `;

      // 3. Enqueue into media_processing_jobs
      const [job] = await sql`
        INSERT INTO media_processing_jobs (
          tenant_id, media_attachment_id, job_type, status
        ) VALUES (
          ${input.tenantId}, ${attachment.id}, ${jobType}, 'queued'
        ) RETURNING id
      `;

      return {
        mediaAttachmentId: attachment.id,
        jobId: job.id,
        status: 'queued',
        duplicate: false,
      };
    });
  }
}
