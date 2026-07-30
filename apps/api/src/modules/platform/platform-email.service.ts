import { getDbClient } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { deliverTransactionalEmail } from '../account/email-delivery.worker.js';

export class PlatformEmailService {
  static async queue(recipient: string, template: 'platform_invitation' | 'platform_mfa_reset' | 'platform_password_reset', link: string) {
    const sql = getDbClient();
    const rows = await sql`
      INSERT INTO platform_email_outbox (recipient, template, payload)
      VALUES (${recipient}, ${template}, ${sql.json({ link })}) RETURNING id
    `;
    const id = rows[0].id;
    if (!env.RESEND_API_KEY) return { id, status: 'pending' as const };

    try {
      const result = await deliverTransactionalEmail(recipient, template, { link });
      await sql`
        UPDATE platform_email_outbox SET status = 'sent', provider_message_id = ${result.id || null},
          attempts = attempts + 1, sent_at = CURRENT_TIMESTAMP, locked_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${id}
      `;
      return { id, status: 'sent' as const };
    } catch (error) {
      await sql`
        UPDATE platform_email_outbox SET status = 'failed', attempts = attempts + 1,
          last_error = ${(error as Error).message}, next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '1 minute',
          locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}
      `;
      return { id, status: 'failed' as const };
    }
  }
}
