import { withTenantContext } from '@ai-saas/shared';
import { env } from '../../config/env.js';

export class EmailService {
  static async queue(tenantId: string, recipient: string, template: string, payload: Record<string, unknown>) {
    const rows = await withTenantContext(tenantId, async (sql: any) => sql`
      INSERT INTO email_outbox (tenant_id, recipient, template, payload)
      VALUES (${tenantId}, ${recipient}, ${template}, ${sql.json(payload)}) RETURNING id
    `);
    const id = rows[0].id;
    if (!env.RESEND_API_KEY) return { id, status: 'pending' };
    const subject = template === 'password_reset' ? 'Reset your password' : template === 'email_verification' ? 'Verify your email' : 'You are invited';
    const link = String(payload.link || '');
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [recipient], subject, html: `<p>${subject}</p><p><a href="${link}">${link}</a></p>` }),
      });
      if (!response.ok) throw new Error(`Email provider returned ${response.status}.`);
      const result = await response.json() as { id?: string };
      await withTenantContext(tenantId, async (sql) => sql`UPDATE email_outbox SET status = 'sent', provider_message_id = ${result.id || null}, attempts = attempts + 1, sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}`);
      return { id, status: 'sent' };
    } catch (error) {
      await withTenantContext(tenantId, async (sql) => sql`UPDATE email_outbox SET status = 'failed', attempts = attempts + 1, last_error = ${(error as Error).message}, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}`);
      return { id, status: 'failed' };
    }
  }
}
