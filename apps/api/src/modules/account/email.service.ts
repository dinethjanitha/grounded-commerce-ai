import { withTenantContext } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { deliverTransactionalEmail } from './email-delivery.worker.js';

export class EmailService {
  static async queue(tenantId: string, recipient: string, template: string, payload: Record<string, unknown>) {
    const rows = await withTenantContext(tenantId, async (sql: any) => sql`
      INSERT INTO email_outbox (tenant_id, recipient, template, payload)
      VALUES (${tenantId}, ${recipient}, ${template}, ${sql.json(payload)}) RETURNING id
    `);
    const id = rows[0].id;
    if (!env.RESEND_API_KEY) return { id, status: 'pending' };
    try {
      const result = await deliverTransactionalEmail(recipient, template, payload);
      await withTenantContext(tenantId, async (sql) => sql`UPDATE email_outbox SET status = 'sent', provider_message_id = ${result.id || null}, attempts = attempts + 1, sent_at = CURRENT_TIMESTAMP, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}`);
      return { id, status: 'sent' };
    } catch (error) {
      await withTenantContext(tenantId, async (sql) => sql`UPDATE email_outbox SET status = 'failed', attempts = attempts + 1, last_error = ${(error as Error).message}, next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '1 minute', locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}`);
      return { id, status: 'failed' };
    }
  }
}
