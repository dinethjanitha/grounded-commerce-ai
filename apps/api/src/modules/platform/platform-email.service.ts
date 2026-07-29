import { getDbClient } from '@ai-saas/shared';
import { env } from '../../config/env.js';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

export class PlatformEmailService {
  static async queue(recipient: string, template: 'platform_invitation' | 'platform_mfa_reset', link: string) {
    const sql = getDbClient();
    const rows = await sql`
      INSERT INTO platform_email_outbox (recipient, template, payload)
      VALUES (${recipient}, ${template}, ${sql.json({ link })}) RETURNING id
    `;
    const id = rows[0].id;
    if (!env.RESEND_API_KEY) return { id, status: 'pending' as const };

    const subject = template === 'platform_invitation'
      ? 'Activate your platform administrator account'
      : 'Reset your platform administrator MFA';
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [recipient],
          subject,
          html: `<p>${escapeHtml(subject)}</p><p><a href="${escapeHtml(link)}">Continue securely</a></p><p>This link is single-use and expires automatically.</p>`,
        }),
      });
      if (!response.ok) throw new Error(`Email provider returned ${response.status}.`);
      const result = await response.json() as { id?: string };
      await sql`
        UPDATE platform_email_outbox SET status = 'sent', provider_message_id = ${result.id || null},
          attempts = attempts + 1, sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${id}
      `;
      return { id, status: 'sent' as const };
    } catch (error) {
      await sql`
        UPDATE platform_email_outbox SET status = 'failed', attempts = attempts + 1,
          last_error = ${(error as Error).message}, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}
      `;
      return { id, status: 'failed' as const };
    }
  }
}
