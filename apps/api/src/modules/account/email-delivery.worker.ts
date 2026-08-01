import { getDbClient } from '@ai-saas/shared';
import { env } from '../../config/env.js';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

function subjectFor(template: string) {
  const subjects: Record<string, string> = {
    password_reset: 'Reset your password',
    email_verification: 'Verify your email',
    invitation: 'You are invited',
    platform_invitation: 'Activate your platform administrator account',
    platform_mfa_reset: 'Reset your platform administrator MFA',
    platform_password_reset: 'Reset your platform administrator password',
  };
  return subjects[template] || 'Account notification';
}

export async function deliverTransactionalEmail(
  recipient: string, template: string, payload: Record<string, unknown>,
) {
  if (!env.RESEND_API_KEY) throw new Error('Email provider is not configured.');
  const subject = subjectFor(template);
  const link = String(payload.link || '');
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
  return response.json() as Promise<{ id?: string }>;
}

export class EmailDeliveryWorker {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;

  static start(intervalMs = 30_000) {
    if (this.timer || !env.RESEND_API_KEY) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), intervalMs);
    this.timer.unref();
  }

  private static tick() {
    void this.runOnce().catch((error) => {
      console.error('Email delivery worker cycle failed:', (error as Error).message || 'Unknown error.');
    });
  }

  static stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  static async runOnce(limit = 20) {
    if (this.running || !env.RESEND_API_KEY) return { processed: 0 };
    this.running = true;
    const sql = getDbClient();
    let processed = 0;
    try {
      const tenantItems = await sql`SELECT * FROM claim_tenant_email_outbox(${limit}::integer)`;
      const platformItems = await sql`SELECT * FROM claim_platform_email_outbox(${limit}::integer)`;
      for (const item of tenantItems) {
        try {
          const result = await deliverTransactionalEmail(item.recipient, item.template, item.payload);
          await sql`SELECT complete_tenant_email_outbox(${item.id}::uuid, TRUE, ${result.id || null}::text, NULL::text)`;
        } catch (error) {
          await sql`SELECT complete_tenant_email_outbox(${item.id}::uuid, FALSE, NULL::text, ${(error as Error).message}::text)`;
        }
        processed += 1;
      }
      for (const item of platformItems) {
        try {
          const result = await deliverTransactionalEmail(item.recipient, item.template, item.payload);
          await sql`SELECT complete_platform_email_outbox(${item.id}::uuid, TRUE, ${result.id || null}::text, NULL::text)`;
        } catch (error) {
          await sql`SELECT complete_platform_email_outbox(${item.id}::uuid, FALSE, NULL::text, ${(error as Error).message}::text)`;
        }
        processed += 1;
      }
      return { processed };
    } finally {
      this.running = false;
    }
  }
}
