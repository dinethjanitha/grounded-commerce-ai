import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { getDbClient, withTenantContext } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret } from '../../security/secret-encryption.js';
import { generateTotpSecret, verifyTotpCode } from '../../security/totp.js';
import { EmailService } from './email.service.js';

export interface SecurityContext { ipAddress?: string; userAgent?: string; requestId?: string; }

export class AccountSecurityService {
  static hash(value: string) { return crypto.createHash('sha256').update(value).digest('hex'); }

  static async event(tenantId: string, userId: string | null, eventType: string, success: boolean, context: SecurityContext = {}, metadata: Record<string, unknown> = {}) {
    await withTenantContext(tenantId, async (sql: any) => sql`
      INSERT INTO auth_events (tenant_id, user_id, event_type, success, ip_address, user_agent, request_id, metadata)
      VALUES (${tenantId}, ${userId}, ${eventType}, ${success}, ${context.ipAddress || null}, ${context.userAgent || null}, ${context.requestId || null}, ${sql.json(metadata)})
    `);
  }

  static async issueToken(tenantId: string, userId: string, email: string, purpose: 'email_verification' | 'password_reset', hours: number) {
    const token = crypto.randomBytes(32).toString('base64url');
    await withTenantContext(tenantId, async (sql) => {
      await sql`UPDATE auth_tokens SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP) WHERE user_id = ${userId} AND purpose = ${purpose} AND used_at IS NULL`;
      await sql`INSERT INTO auth_tokens (tenant_id, user_id, purpose, token_hash, expires_at) VALUES (${tenantId}, ${userId}, ${purpose}, ${this.hash(token)}, CURRENT_TIMESTAMP + (${hours} * INTERVAL '1 hour'))`;
    });
    const path = purpose === 'password_reset' ? 'reset-password' : 'verify-email';
    await EmailService.queue(tenantId, email, purpose, { link: `${env.APP_WEB_URL}/${path}?token=${encodeURIComponent(token)}` });
    return env.NODE_ENV === 'production' ? undefined : token;
  }

  static async requestEmailVerification(tenantId: string, userId: string, email: string) {
    const user = await withTenantContext(tenantId, async (sql) => sql`SELECT email_verified_at FROM users WHERE id = ${userId}`);
    if (!user.length) throw new Error('User was not found.');
    if (user[0].email_verified_at) return { already_verified: true };
    return { sent: true, verification_token: await this.issueToken(tenantId, userId, email, 'email_verification', 24) };
  }

  static async resendEmailVerification(email: string) {
    const sql = getDbClient();
    const rows = await sql`SELECT * FROM get_auth_user_by_email(${email})`;
    const user = rows[0];
    if (!user || !user.is_active || user.tenant_status !== 'active' || user.email_verified_at) return { accepted: true };
    const token = await this.issueToken(user.tenant_id, user.id, user.email, 'email_verification', 24);
    return { accepted: true, verification_token: token };
  }

  static async verifyEmail(token: string) {
    const hash = this.hash(token);
    const sql = getDbClient();
    const contexts = await sql`SELECT * FROM get_auth_token_context(${hash}, 'email_verification')`;
    const item = contexts[0];
    if (!item || item.used_at || new Date(item.expires_at).getTime() <= Date.now()) throw new Error('Verification token is invalid or expired.');
    await withTenantContext(item.tenant_id, async (tenantSql) => {
      const locked = await tenantSql`SELECT id FROM auth_tokens WHERE id = ${item.id} AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP FOR UPDATE`;
      if (!locked.length) throw new Error('Verification token is invalid or expired.');
      await tenantSql`UPDATE users SET email_verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ${item.user_id}`;
      await tenantSql`UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ${item.id}`;
    });
    await this.event(item.tenant_id, item.user_id, 'email.verified', true);
  }

  static async forgotPassword(email: string) {
    const sql = getDbClient();
    const users = await sql`SELECT * FROM get_auth_user_by_email(${email})`;
    const user = users[0];
    if (!user || !user.is_active || user.tenant_status !== 'active') return { accepted: true };
    const token = await this.issueToken(user.tenant_id, user.id, user.email, 'password_reset', 1);
    await this.event(user.tenant_id, user.id, 'password.reset_requested', true);
    return { accepted: true, reset_token: token };
  }

  static async resetPassword(token: string, password: string) {
    const hash = this.hash(token);
    const sql = getDbClient();
    const contexts = await sql`SELECT * FROM get_auth_token_context(${hash}, 'password_reset')`;
    const item = contexts[0];
    if (!item || item.used_at || new Date(item.expires_at).getTime() <= Date.now()) throw new Error('Password-reset token is invalid or expired.');
    const passwordHash = await bcrypt.hash(password, 12);
    await withTenantContext(item.tenant_id, async (tenantSql) => {
      const locked = await tenantSql`SELECT id FROM auth_tokens WHERE id = ${item.id} AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP FOR UPDATE`;
      if (!locked.length) throw new Error('Password-reset token is invalid or expired.');
      await tenantSql`UPDATE users SET password_hash = ${passwordHash}, password_changed_at = CURRENT_TIMESTAMP, auth_version = auth_version + 1, failed_login_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ${item.user_id}`;
      await tenantSql`UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ${item.id}`;
      await tenantSql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE user_id = ${item.user_id} AND revoked_at IS NULL`;
    });
    await this.event(item.tenant_id, item.user_id, 'password.reset_completed', true);
  }

  static async changePassword(tenantId: string, userId: string, currentPassword: string, newPassword: string, context: SecurityContext) {
    const rows = await withTenantContext(tenantId, async (sql) => sql`SELECT password_hash FROM users WHERE id = ${userId}`);
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      await this.event(tenantId, userId, 'password.change', false, context);
      throw new Error('Current password is incorrect.');
    }
    const hash = await bcrypt.hash(newPassword, 12);
    await withTenantContext(tenantId, async (sql) => {
      await sql`UPDATE users SET password_hash = ${hash}, password_changed_at = CURRENT_TIMESTAMP, auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ${userId}`;
      await sql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE user_id = ${userId} AND revoked_at IS NULL`;
    });
    await this.event(tenantId, userId, 'password.change', true, context);
  }

  static async listSessions(tenantId: string, userId: string) {
    return withTenantContext(tenantId, async (sql) => sql`
      SELECT id, jti, created_at, last_used_at, expires_at, revoked_at, ip_address, user_agent, device_name
      FROM refresh_tokens WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 100
    `);
  }

  static async getSecurityProfile(tenantId: string, userId: string) {
    const rows = await withTenantContext(tenantId, async (sql) => sql`
      SELECT email_verified_at, mfa_enabled, password_changed_at, failed_login_attempts, locked_until
      FROM users WHERE id = ${userId}
    `);
    if (!rows[0]) throw new Error('User was not found.');
    return {
      email_verified: Boolean(rows[0].email_verified_at),
      email_verified_at: rows[0].email_verified_at,
      mfa_enabled: Boolean(rows[0].mfa_enabled),
      password_changed_at: rows[0].password_changed_at,
      failed_login_attempts: Number(rows[0].failed_login_attempts),
      locked_until: rows[0].locked_until,
    };
  }

  static async revokeSession(tenantId: string, userId: string, sessionId: string, context: SecurityContext) {
    const rows = await withTenantContext(tenantId, async (sql) => sql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ${sessionId} AND user_id = ${userId} AND revoked_at IS NULL RETURNING id`);
    if (!rows.length) throw new Error('Active session was not found.');
    await this.event(tenantId, userId, 'session.revoked', true, context, { session_id: sessionId });
  }

  static async setupMfa(tenantId: string, userId: string, email: string) {
    const secret = generateTotpSecret();
    await withTenantContext(tenantId, async (sql) => sql`UPDATE users SET mfa_secret_encrypted = ${encryptSecret(secret)}, mfa_enabled = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ${userId}`);
    return { secret, otpauth_url: `otpauth://totp/${encodeURIComponent('AI SaaS')}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent('AI SaaS')}` };
  }

  static async confirmMfa(tenantId: string, userId: string, code: string, context: SecurityContext) {
    const rows = await withTenantContext(tenantId, async (sql) => sql`SELECT mfa_secret_encrypted FROM users WHERE id = ${userId}`);
    if (!rows[0]?.mfa_secret_encrypted || !verifyTotpCode(decryptSecret(rows[0].mfa_secret_encrypted), code)) throw new Error('MFA code is invalid.');
    await withTenantContext(tenantId, async (sql) => {
      await sql`UPDATE users SET mfa_enabled = TRUE, auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ${userId}`;
      await sql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE user_id = ${userId} AND revoked_at IS NULL`;
    });
    await this.event(tenantId, userId, 'mfa.enabled', true, context);
  }

  static async disableMfa(tenantId: string, userId: string, password: string, code: string, context: SecurityContext) {
    const rows = await withTenantContext(tenantId, async (sql) => sql`SELECT password_hash, mfa_secret_encrypted, mfa_enabled FROM users WHERE id = ${userId}`);
    const user = rows[0];
    if (!user?.mfa_enabled || !(await bcrypt.compare(password, user.password_hash)) || !verifyTotpCode(decryptSecret(user.mfa_secret_encrypted), code)) throw new Error('Password or MFA code is invalid.');
    await withTenantContext(tenantId, async (sql) => {
      await sql`UPDATE users SET mfa_enabled = FALSE, mfa_secret_encrypted = NULL, auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ${userId}`;
      await sql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE user_id = ${userId} AND revoked_at IS NULL`;
    });
    await this.event(tenantId, userId, 'mfa.disabled', true, context);
  }

  static async listEvents(tenantId: string, userId: string) {
    return withTenantContext(tenantId, async (sql) => sql`SELECT id, event_type, success, ip_address, user_agent, request_id, metadata, created_at FROM auth_events WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 100`);
  }
}
