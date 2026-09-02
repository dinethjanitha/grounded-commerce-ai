import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
  AcceptPlatformAdminInvitationDto, CompletePlatformAdminMfaResetDto,
  CreatePlatformAdminInvitationDto, getDbClient, PaginationDto, PlatformAdminRole,
  PlatformAuditQueryDto, PlatformJwtPayload, PlatformLoginDto, PlatformTenantPlanDto, PlatformTenantStatusDto,
  TokenPair, UpdatePlatformAdminDto, withTenantContext,
} from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret } from '../../security/secret-encryption.js';
import { generateTotpSecret, verifyTotpCode } from '../../security/totp.js';
import { PlatformEmailService } from './platform-email.service.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { RealtimeHub } from '../realtime/realtime.hub.js';
import { RealtimeOutboxWorker } from '../realtime/realtime-outbox.worker.js';
import { Module5LifecycleWorker } from '../operations/module5-lifecycle.worker.js';

interface PlatformAuditContext { adminId: string; ipAddress?: string; userAgent?: string; requestId?: string; }
type PlatformSecurityContext = Omit<PlatformAuditContext, 'adminId'>;

const DUMMY_PLATFORM_PASSWORD_HASH = bcrypt.hashSync('invalid-platform-password', 12);

export class PlatformService {
  private static accessSecret() { return env.PLATFORM_JWT_SECRET || env.JWT_SECRET; }
  private static refreshSecret() { return env.PLATFORM_JWT_REFRESH_SECRET || env.JWT_REFRESH_SECRET; }
  private static hash(token: string) { return crypto.createHash('sha256').update(token).digest('hex'); }

  private static readSecret(value: string) {
    try { return decryptSecret(value); } catch {
      if (/^[A-Z2-7]+$/.test(value)) return value;
      throw new Error('Protected platform secret could not be decrypted.');
    }
  }

  private static describeDevice(userAgent?: string) {
    if (!userAgent) return null;
    if (/mobile|android|iphone/i.test(userAgent)) return 'Mobile browser';
    if (/windows/i.test(userAgent)) return 'Windows browser';
    if (/macintosh|mac os/i.test(userAgent)) return 'Mac browser';
    return 'Web browser';
  }

  private static async securityEvent(
    adminId: string | null, eventType: string, success: boolean,
    context: PlatformSecurityContext = {}, metadata: Record<string, unknown> = {}, sql: any = getDbClient(),
  ) {
    await sql`
      INSERT INTO platform_auth_events
        (platform_admin_id, event_type, success, ip_address, user_agent, request_id, metadata)
      VALUES (${adminId}, ${eventType}, ${success}, ${context.ipAddress || null},
        ${context.userAgent || null}, ${context.requestId || null}, ${sql.json(metadata)})
    `;
  }

  private static async recordLoginFailure(adminId: string, eventType: string, context: PlatformSecurityContext) {
    const sql = getDbClient();
    await sql.begin(async (tx: any) => {
      const rows = await tx`
        UPDATE platform_admins SET
          failed_login_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= CURRENT_TIMESTAMP
            THEN 1 ELSE failed_login_attempts + 1 END,
          locked_until = CASE WHEN locked_until IS NOT NULL AND locked_until <= CURRENT_TIMESTAMP
            THEN NULL WHEN failed_login_attempts + 1 >= 5
            THEN CURRENT_TIMESTAMP + INTERVAL '15 minutes' ELSE locked_until END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${adminId}
        RETURNING failed_login_attempts, locked_until
      `;
      await this.securityEvent(adminId, eventType, false, context, {
        failed_login_attempts: Number(rows[0]?.failed_login_attempts || 0),
        locked: Boolean(rows[0]?.locked_until),
      }, tx);
    });
  }

  static async login(dto: PlatformLoginDto, context: PlatformSecurityContext = {}) {
    const sql = getDbClient();
    const rows = await sql`
      SELECT id, email, password_hash, role, mfa_secret, is_active, auth_version,
        mfa_reset_required, failed_login_attempts, locked_until
      FROM platform_admins WHERE LOWER(email) = LOWER(${dto.email}) LIMIT 1
    `;
    const admin = rows[0];
    if (!admin) {
      await bcrypt.compare(dto.password, DUMMY_PLATFORM_PASSWORD_HASH);
      await this.securityEvent(null, 'login.password', false, context);
      throw new Error('Invalid platform administrator credentials.');
    }
    if (!admin.is_active) {
      await bcrypt.compare(dto.password, admin.password_hash);
      await this.securityEvent(admin.id, 'login.password', false, context, { inactive: true });
      throw new Error('Invalid platform administrator credentials.');
    }
    if (admin.locked_until && new Date(admin.locked_until).getTime() > Date.now()) {
      await bcrypt.compare(dto.password, admin.password_hash);
      await this.securityEvent(admin.id, 'login.blocked', false, context, { locked_until: admin.locked_until });
      throw new Error('Platform account is temporarily locked. Use password recovery or try again later.');
    }
    if (!(await bcrypt.compare(dto.password, admin.password_hash))) {
      await this.recordLoginFailure(admin.id, 'login.password', context);
      throw new Error('Invalid platform administrator credentials.');
    }
    if (admin.mfa_reset_required) {
      await this.securityEvent(admin.id, 'login.blocked', false, context, { mfa_reset_required: true });
      throw new Error('MFA recovery must be completed before sign-in.');
    }
    await this.securityEvent(admin.id, 'login.password', true, context);
    const challengeJti = crypto.randomUUID();
    const challenge = jwt.sign({
      platformAdminId: admin.id, email: admin.email, role: admin.role,
      authVersion: Number(admin.auth_version), tokenType: 'mfa_challenge', jti: challengeJti,
    } satisfies PlatformJwtPayload, this.accessSecret(), {
      algorithm: 'HS256', issuer: env.PLATFORM_JWT_ISSUER, audience: env.PLATFORM_JWT_AUDIENCE, expiresIn: '5m',
    });
    await sql`
      INSERT INTO platform_mfa_challenges (platform_admin_id, jti, expires_at)
      VALUES (${admin.id}, ${challengeJti}, CURRENT_TIMESTAMP + INTERVAL '5 minutes')
    `;
    return { mfa_required: true, challenge_token: challenge };
  }

  static async verifyMfa(challengeToken: string, code: string, context: PlatformSecurityContext = {}): Promise<TokenPair> {
    let decoded: PlatformJwtPayload;
    try {
      decoded = jwt.verify(challengeToken, this.accessSecret(), {
        algorithms: ['HS256'], issuer: env.PLATFORM_JWT_ISSUER, audience: env.PLATFORM_JWT_AUDIENCE,
      }) as PlatformJwtPayload;
      if (decoded.tokenType !== 'mfa_challenge') throw new Error('Wrong token type.');
    } catch {
      await this.securityEvent(null, 'login.mfa', false, context, { invalid_challenge: true });
      throw new Error('MFA challenge is invalid or expired.');
    }
    const sql = getDbClient();
    const result = await sql.begin(async (tx: any) => {
      const rows = await tx`
        SELECT a.id, a.email, a.role, a.mfa_secret, a.is_active, a.auth_version,
          a.locked_until, c.id AS challenge_id
        FROM platform_mfa_challenges c JOIN platform_admins a ON a.id = c.platform_admin_id
        WHERE c.platform_admin_id = ${decoded.platformAdminId} AND c.jti = ${decoded.jti}
          AND c.used_at IS NULL AND c.expires_at > CURRENT_TIMESTAMP
        FOR UPDATE
      `;
      const admin = rows[0];
      const locked = admin?.locked_until && new Date(admin.locked_until).getTime() > Date.now();
      if (!admin || !admin.is_active || locked || Number(admin.auth_version) !== decoded.authVersion) {
        return { status: 'invalid' as const, adminId: admin?.id || null };
      }
      if (!verifyTotpCode(this.readSecret(admin.mfa_secret), code)) {
        const failed = await tx`
          UPDATE platform_admins SET
            failed_login_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= CURRENT_TIMESTAMP
              THEN 1 ELSE failed_login_attempts + 1 END,
            locked_until = CASE WHEN locked_until IS NOT NULL AND locked_until <= CURRENT_TIMESTAMP
              THEN NULL WHEN failed_login_attempts + 1 >= 5
              THEN CURRENT_TIMESTAMP + INTERVAL '15 minutes' ELSE locked_until END,
            updated_at = CURRENT_TIMESTAMP WHERE id = ${admin.id}
          RETURNING failed_login_attempts, locked_until
        `;
        await this.securityEvent(admin.id, 'login.mfa', false, context, {
          failed_login_attempts: Number(failed[0].failed_login_attempts), locked: Boolean(failed[0].locked_until),
        }, tx);
        return { status: 'invalid' as const, adminId: admin.id };
      }
      const pair = this.buildPair(admin);
      await tx`UPDATE platform_mfa_challenges SET used_at = CURRENT_TIMESTAMP WHERE id = ${admin.challenge_id}`;
      await tx`
        INSERT INTO platform_refresh_tokens (platform_admin_id, token_hash, jti, expires_at)
        VALUES (${admin.id}, ${pair.refreshHash}, ${pair.refreshJti}, ${pair.refreshExpiresAt})
      `;
      await tx`
        UPDATE platform_refresh_tokens SET ip_address = ${context.ipAddress || null},
          user_agent = ${context.userAgent || null}, device_name = ${this.describeDevice(context.userAgent)}
        WHERE platform_admin_id = ${admin.id} AND jti = ${pair.refreshJti}
      `;
      await tx`
        UPDATE platform_admins SET last_login_at = CURRENT_TIMESTAMP, failed_login_attempts = 0,
          locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ${admin.id}
      `;
      await this.securityEvent(admin.id, 'login.mfa', true, context, {}, tx);
      return { status: 'ok' as const, pair };
    });
    if (result.status !== 'ok') throw new Error('MFA verification failed.');
    return { access_token: result.pair.access_token, refresh_token: result.pair.refresh_token };
  }

  static async refresh(rawToken: string, context: PlatformSecurityContext = {}): Promise<TokenPair> {
    const decoded = this.verifyRefresh(rawToken);
    const sql = getDbClient();
    const result = await sql.begin(async (tx: any) => {
      const rows = await tx`
        SELECT r.id, r.revoked_at, r.expires_at, a.id AS admin_id, a.email, a.role, a.is_active, a.auth_version
        FROM platform_refresh_tokens r JOIN platform_admins a ON a.id = r.platform_admin_id
        WHERE r.token_hash = ${this.hash(rawToken)} AND r.jti = ${decoded.jti} FOR UPDATE
      `;
      const session = rows[0];
      if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now() || !session.is_active || Number(session.auth_version) !== decoded.authVersion) {
        await tx`
          UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
          WHERE platform_admin_id = ${decoded.platformAdminId} AND revoked_at IS NULL
        `;
        return { status: 'reuse' as const };
      }
      const pair = this.buildPair(session);
      await tx`UPDATE platform_refresh_tokens SET revoked_at = CURRENT_TIMESTAMP, replaced_by_jti = ${pair.refreshJti}, last_used_at = CURRENT_TIMESTAMP WHERE id = ${session.id}`;
      await tx`
        INSERT INTO platform_refresh_tokens
          (platform_admin_id, token_hash, jti, expires_at, ip_address, user_agent, device_name)
        VALUES (${session.admin_id}, ${pair.refreshHash}, ${pair.refreshJti}, ${pair.refreshExpiresAt},
          ${context.ipAddress ?? null}, ${context.userAgent ?? null}, ${this.describeDevice(context.userAgent)})
      `;
      return { status: 'ok' as const, pair };
    });
    if (result.status !== 'ok') throw new Error('Platform refresh-token reuse detected. All platform sessions were revoked.');
    return { access_token: result.pair.access_token, refresh_token: result.pair.refresh_token };
  }

  static async logout(rawToken: string): Promise<void> {
    const decoded = this.verifyRefresh(rawToken);
    const sql = getDbClient();
    await sql`UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE token_hash = ${this.hash(rawToken)} AND platform_admin_id = ${decoded.platformAdminId}`;
  }

  private static buildPair(admin: any) {
    const identity = { platformAdminId: admin.admin_id || admin.id, email: admin.email, role: admin.role, authVersion: Number(admin.auth_version) };
    const refreshJti = crypto.randomUUID();
    const options = { algorithm: 'HS256' as const, issuer: env.PLATFORM_JWT_ISSUER, audience: env.PLATFORM_JWT_AUDIENCE };
    const accessToken = jwt.sign({ ...identity, tokenType: 'platform_access', jti: crypto.randomUUID(), sessionJti: refreshJti }, this.accessSecret(), { ...options, expiresIn: env.PLATFORM_JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
    const refreshToken = jwt.sign({ ...identity, tokenType: 'platform_refresh', jti: refreshJti, sessionJti: refreshJti }, this.refreshSecret(), { ...options, expiresIn: env.PLATFORM_JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
    const payload = jwt.decode(refreshToken) as jwt.JwtPayload;
    return { access_token: accessToken, refresh_token: refreshToken, refreshJti, refreshHash: this.hash(refreshToken), refreshExpiresAt: new Date(payload.exp! * 1000) };
  }

  private static verifyRefresh(token: string): PlatformJwtPayload {
    try {
      const decoded = jwt.verify(token, this.refreshSecret(), { algorithms: ['HS256'], issuer: env.PLATFORM_JWT_ISSUER, audience: env.PLATFORM_JWT_AUDIENCE }) as PlatformJwtPayload;
      if (decoded.tokenType !== 'platform_refresh') throw new Error('Wrong token type.');
      return decoded;
    } catch { throw new Error('Platform refresh token is invalid or expired.'); }
  }

  private static async platformQuery<T>(adminId: string, callback: (sql: any) => Promise<T>): Promise<T> {
    const sql = getDbClient();
    return sql.begin(async (tx: any) => {
      await tx`SELECT set_config('app.current_platform_admin_id', ${adminId}, true)`;
      return callback(tx);
    }) as unknown as T;
  }

  private static otpAuthUrl(email: string, secret: string) {
    const issuer = 'AI SaaS Platform';
    return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
  }

  private static async auditStaff(
    sql: any, context: PlatformAuditContext, action: string, targetType: string,
    targetId: string | null, previous: unknown, next: unknown, reason: string,
  ) {
    await sql`SELECT platform_write_staff_audit(
      ${action}, ${targetType}, ${targetId}, ${sql.json(previous)}, ${sql.json(next)},
      ${context.ipAddress || ''}, ${context.requestId || ''}, ${reason}
    )`;
  }

  static async listAdministrators(adminId: string, pagination: PaginationDto) {
    const offset = (pagination.page - 1) * pagination.limit;
    return this.platformQuery(adminId, async (sql) => {
      if (!(await sql`SELECT platform_admin_has_role(ARRAY['superadmin']::TEXT[]) AS allowed`)[0]?.allowed) {
        throw new Error('Superadmin access is required.');
      }
      await sql`
        UPDATE platform_admin_invitations SET status = 'expired', updated_at = CURRENT_TIMESTAMP
        WHERE status = 'pending' AND expires_at <= CURRENT_TIMESTAMP
      `;
      const administrators = await sql`
        SELECT id, email, full_name, role, is_active, mfa_reset_required, last_login_at,
          created_at, updated_at, COUNT(*) OVER() AS total_count
        FROM platform_admins
        WHERE ${pagination.search} = '' OR email ILIKE ${`%${pagination.search}%`} OR full_name ILIKE ${`%${pagination.search}%`}
        ORDER BY created_at ASC LIMIT ${pagination.limit} OFFSET ${offset}
      `;
      const invitations = await sql`
        SELECT id, email, full_name, role, status, invited_by, expires_at, accepted_at,
          revoked_at, created_at, updated_at
        FROM platform_admin_invitations
        WHERE (${pagination.search} = '' OR email ILIKE ${`%${pagination.search}%`} OR full_name ILIKE ${`%${pagination.search}%`})
          AND status = 'pending'
        ORDER BY created_at DESC LIMIT 100
      `;
      return {
        administrators,
        invitations,
        page: pagination.page,
        limit: pagination.limit,
        total: Number(administrators[0]?.total_count || 0),
      };
    });
  }

  static async createAdministratorInvitation(
    dto: CreatePlatformAdminInvitationDto, context: PlatformAuditContext,
  ) {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hash(rawToken);
    const mfaSecret = generateTotpSecret();
    const protectedMfaSecret = encryptSecret(mfaSecret);
    const expiresAt = new Date(Date.now() + dto.expires_in_hours * 60 * 60 * 1000);
    const invitation: any = await this.platformQuery(context.adminId, async (sql) => {
      if (!(await sql`SELECT platform_admin_has_role(ARRAY['superadmin']::TEXT[]) AS allowed`)[0]?.allowed) {
        throw new Error('Superadmin access is required.');
      }
      await sql`
        UPDATE platform_admin_invitations SET status = 'expired', updated_at = CURRENT_TIMESTAMP
        WHERE status = 'pending' AND expires_at <= CURRENT_TIMESTAMP
      `;
      const existing = await sql`SELECT id FROM platform_admins WHERE LOWER(email) = LOWER(${dto.email}) LIMIT 1`;
      if (existing.length) throw new Error('A platform administrator with that email already exists.');
      try {
        const rows = await sql`
          INSERT INTO platform_admin_invitations
            (email, full_name, role, token_hash, mfa_secret, invited_by, expires_at)
          VALUES (${dto.email}, ${dto.full_name}, ${dto.role}, ${tokenHash}, ${protectedMfaSecret}, ${context.adminId}, ${expiresAt})
          RETURNING id, email, full_name, role, status, invited_by, expires_at, created_at
        `;
        await this.auditStaff(sql, context, 'platform_admin.invited', 'platform_admin_invitation', rows[0].id, null, rows[0], 'Platform administrator invitation created.');
        return rows[0];
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new Error('A pending platform administrator invitation already exists for that email.');
        throw error;
      }
    });
    const link = `${process.env.APP_WEB_URL || 'http://localhost:3000'}/platform/activate?token=${encodeURIComponent(rawToken)}`;
    const delivery = await PlatformEmailService.queue(invitation.email, 'platform_invitation', link);
    return { ...invitation, delivery_status: delivery.status, ...(env.NODE_ENV !== 'production' ? { activation_token: rawToken } : {}) };
  }

  static async resendAdministratorInvitation(invitationId: string, context: PlatformAuditContext) {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hash(rawToken);
    const mfaSecret = generateTotpSecret();
    const protectedMfaSecret = encryptSecret(mfaSecret);
    const invitation: any = await this.platformQuery(context.adminId, async (sql) => {
      const rows = await sql`
        UPDATE platform_admin_invitations SET token_hash = ${tokenHash}, mfa_secret = ${protectedMfaSecret},
          expires_at = CURRENT_TIMESTAMP + INTERVAL '72 hours', updated_at = CURRENT_TIMESTAMP
        WHERE id = ${invitationId} AND status = 'pending' AND expires_at > CURRENT_TIMESTAMP
          AND platform_admin_has_role(ARRAY['superadmin']::TEXT[])
        RETURNING id, email, full_name, role, status, invited_by, expires_at, created_at
      `;
      if (!rows.length) throw new Error('Pending platform administrator invitation was not found.');
      await this.auditStaff(sql, context, 'platform_admin.invitation_resent', 'platform_admin_invitation', invitationId, null, rows[0], 'Platform administrator invitation resent.');
      return rows[0];
    });
    const link = `${process.env.APP_WEB_URL || 'http://localhost:3000'}/platform/activate?token=${encodeURIComponent(rawToken)}`;
    const delivery = await PlatformEmailService.queue(invitation.email, 'platform_invitation', link);
    return { ...invitation, delivery_status: delivery.status, ...(env.NODE_ENV !== 'production' ? { activation_token: rawToken } : {}) };
  }

  static async revokeAdministratorInvitation(invitationId: string, reason: string, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      const previous = await sql`
        SELECT id, email, full_name, role, status, expires_at FROM platform_admin_invitations
        WHERE id = ${invitationId} AND status = 'pending' FOR UPDATE
      `;
      if (!previous.length) throw new Error('Pending platform administrator invitation was not found.');
      if (!(await sql`SELECT platform_admin_has_role(ARRAY['superadmin']::TEXT[]) AS allowed`)[0]?.allowed) throw new Error('Superadmin access is required.');
      const rows = await sql`
        UPDATE platform_admin_invitations SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${invitationId}
        RETURNING id, email, full_name, role, status, revoked_at
      `;
      await this.auditStaff(sql, context, 'platform_admin.invitation_revoked', 'platform_admin_invitation', invitationId, previous[0], rows[0], reason);
      return rows[0];
    });
  }

  static async getAdministratorInvitation(rawToken: string) {
    const sql = getDbClient();
    const rows = await sql`
      SELECT id, email, full_name, role, status, mfa_secret, expires_at
      FROM platform_admin_invitations WHERE token_hash = ${this.hash(rawToken)} LIMIT 1
    `;
    const invitation = rows[0];
    if (!invitation || invitation.status !== 'pending' || new Date(invitation.expires_at).getTime() <= Date.now()) {
      if (invitation?.status === 'pending') await sql`UPDATE platform_admin_invitations SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ${invitation.id}`;
      throw new Error('Platform administrator invitation is invalid or expired.');
    }
    const mfaSecret = this.readSecret(invitation.mfa_secret);
    return {
      email: invitation.email,
      full_name: invitation.full_name,
      role: invitation.role,
      mfa_secret: mfaSecret,
      otpauth_url: this.otpAuthUrl(invitation.email, mfaSecret),
      expires_at: invitation.expires_at,
    };
  }

  static async acceptAdministratorInvitation(dto: AcceptPlatformAdminInvitationDto, request: Omit<PlatformAuditContext, 'adminId'>) {
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const sql = getDbClient();
    return sql.begin(async (tx: any) => {
      const rows = await tx`
        SELECT id, email, full_name, role, mfa_secret, status, expires_at
        FROM platform_admin_invitations WHERE token_hash = ${this.hash(dto.token)} FOR UPDATE
      `;
      const invitation = rows[0];
      if (!invitation || invitation.status !== 'pending' || new Date(invitation.expires_at).getTime() <= Date.now()) {
        throw new Error('Platform administrator invitation is invalid or expired.');
      }
      if (!verifyTotpCode(this.readSecret(invitation.mfa_secret), dto.code)) throw new Error('MFA verification failed.');
      const existing = await tx`SELECT id FROM platform_admins WHERE LOWER(email) = LOWER(${invitation.email}) LIMIT 1`;
      if (existing.length) throw new Error('A platform administrator with that email already exists.');
      const admins = await tx`
        INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret, password_changed_at)
        VALUES (${invitation.email}, ${passwordHash}, ${invitation.full_name}, ${invitation.role}, ${invitation.mfa_secret}, CURRENT_TIMESTAMP)
        RETURNING id, email, full_name, role, is_active, created_at
      `;
      await tx`
        UPDATE platform_admin_invitations SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${invitation.id}
      `;
      await tx`SELECT platform_write_identity_audit(
        ${admins[0].id}, 'platform_admin.invitation_accepted', ${tx.json({ invitation_id: invitation.id })},
        ${tx.json(admins[0])}, ${request.ipAddress || ''}, ${request.requestId || ''}
      )`;
      await this.securityEvent(admins[0].id, 'account.activated', true, request, { invitation_id: invitation.id }, tx);
      return admins[0];
    });
  }

  static async updateAdministrator(targetId: string, dto: UpdatePlatformAdminDto, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      if (!(await sql`SELECT platform_admin_has_role(ARRAY['superadmin']::TEXT[]) AS allowed`)[0]?.allowed) throw new Error('Superadmin access is required.');
      const rows = await sql`
        SELECT id, email, full_name, role, is_active, mfa_reset_required, last_login_at, created_at, updated_at
        FROM platform_admins WHERE id IN (${context.adminId}, ${targetId}) FOR UPDATE
      `;
      const target = rows.find((row: any) => row.id === targetId);
      if (!target) throw new Error('Platform administrator was not found.');
      const nextRole: PlatformAdminRole = dto.role || target.role;
      const nextActive = dto.is_active ?? target.is_active;
      if (targetId === context.adminId && nextActive === false) throw new Error('You cannot deactivate your own platform account.');
      if (targetId === context.adminId && nextRole !== target.role) throw new Error('You cannot change your own platform role.');
      if (nextRole === target.role && nextActive === target.is_active) throw new Error('The requested platform administrator state is already active.');
      const updated = await sql`
        UPDATE platform_admins SET role = ${nextRole}, is_active = ${nextActive},
          auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${targetId}
        RETURNING id, email, full_name, role, is_active, mfa_reset_required, last_login_at, created_at, updated_at
      `;
      await sql`UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${targetId} AND revoked_at IS NULL`;
      await sql`UPDATE platform_mfa_challenges SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${targetId} AND used_at IS NULL`;
      await this.auditStaff(sql, context, 'platform_admin.updated', 'platform_admin', targetId, target, updated[0], dto.reason);
      return updated[0];
    });
  }

  static async requestAdministratorMfaReset(targetId: string, reason: string, context: PlatformAuditContext) {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hash(rawToken);
    const mfaSecret = generateTotpSecret();
    const protectedMfaSecret = encryptSecret(mfaSecret);
    const target: any = await this.platformQuery(context.adminId, async (sql) => {
      if (!(await sql`SELECT platform_admin_has_role(ARRAY['superadmin']::TEXT[]) AS allowed`)[0]?.allowed) throw new Error('Superadmin access is required.');
      const targets = await sql`
        SELECT id, email, full_name, role, is_active, mfa_reset_required FROM platform_admins
        WHERE id = ${targetId} FOR UPDATE
      `;
      if (!targets.length || !targets[0].is_active) throw new Error('An active platform administrator was not found.');
      await sql`
        UPDATE platform_admin_mfa_resets SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP
        WHERE platform_admin_id = ${targetId} AND status = 'pending'
      `;
      await sql`
        INSERT INTO platform_admin_mfa_resets
          (platform_admin_id, token_hash, mfa_secret, requested_by, expires_at)
        VALUES (${targetId}, ${tokenHash}, ${protectedMfaSecret}, ${context.adminId}, CURRENT_TIMESTAMP + INTERVAL '1 hour')
      `;
      await sql`
        UPDATE platform_admins SET mfa_reset_required = TRUE, auth_version = auth_version + 1,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${targetId}
      `;
      await sql`UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${targetId} AND revoked_at IS NULL`;
      await sql`UPDATE platform_mfa_challenges SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${targetId} AND used_at IS NULL`;
      await this.auditStaff(sql, context, 'platform_admin.mfa_reset_requested', 'platform_admin', targetId, targets[0], { ...targets[0], mfa_reset_required: true }, reason);
      await this.securityEvent(targetId, 'mfa.recovery_requested', true, context, { requested_by: context.adminId }, sql);
      return targets[0];
    });
    const link = `${process.env.APP_WEB_URL || 'http://localhost:3000'}/platform/recover-mfa?token=${encodeURIComponent(rawToken)}`;
    const delivery = await PlatformEmailService.queue(target.email, 'platform_mfa_reset', link);
    return { delivery_status: delivery.status, ...(env.NODE_ENV !== 'production' ? { recovery_token: rawToken } : {}) };
  }

  static async getAdministratorMfaReset(rawToken: string) {
    const sql = getDbClient();
    const rows = await sql`
      SELECT r.id, r.status, r.mfa_secret, r.expires_at, a.email, a.full_name, a.is_active
      FROM platform_admin_mfa_resets r JOIN platform_admins a ON a.id = r.platform_admin_id
      WHERE r.token_hash = ${this.hash(rawToken)} LIMIT 1
    `;
    const reset = rows[0];
    if (!reset || reset.status !== 'pending' || !reset.is_active || new Date(reset.expires_at).getTime() <= Date.now()) {
      throw new Error('Platform MFA recovery link is invalid or expired.');
    }
    const mfaSecret = this.readSecret(reset.mfa_secret);
    return {
      email: reset.email,
      full_name: reset.full_name,
      mfa_secret: mfaSecret,
      otpauth_url: this.otpAuthUrl(reset.email, mfaSecret),
      expires_at: reset.expires_at,
    };
  }

  static async completeAdministratorMfaReset(dto: CompletePlatformAdminMfaResetDto, request: Omit<PlatformAuditContext, 'adminId'>) {
    const sql = getDbClient();
    return sql.begin(async (tx: any) => {
      const rows = await tx`
        SELECT r.id, r.platform_admin_id, r.status, r.mfa_secret, r.expires_at,
          a.email, a.is_active, a.mfa_reset_required
        FROM platform_admin_mfa_resets r JOIN platform_admins a ON a.id = r.platform_admin_id
        WHERE r.token_hash = ${this.hash(dto.token)} FOR UPDATE
      `;
      const reset = rows[0];
      if (!reset || reset.status !== 'pending' || !reset.is_active || new Date(reset.expires_at).getTime() <= Date.now()) {
        throw new Error('Platform MFA recovery link is invalid or expired.');
      }
      if (!verifyTotpCode(this.readSecret(reset.mfa_secret), dto.code)) throw new Error('MFA verification failed.');
      const admins = await tx`
        UPDATE platform_admins SET mfa_secret = ${reset.mfa_secret}, mfa_reset_required = FALSE,
          failed_login_attempts = 0, locked_until = NULL,
          auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${reset.platform_admin_id}
        RETURNING id, email, full_name, role, is_active, mfa_reset_required, updated_at
      `;
      await tx`UPDATE platform_admin_mfa_resets SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = ${reset.id}`;
      await tx`UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${reset.platform_admin_id} AND revoked_at IS NULL`;
      await tx`SELECT platform_write_identity_audit(
        ${reset.platform_admin_id}, 'platform_admin.mfa_reset_completed', ${tx.json({ mfa_reset_required: true })},
        ${tx.json(admins[0])}, ${request.ipAddress || ''}, ${request.requestId || ''}
      )`;
      await this.securityEvent(reset.platform_admin_id, 'mfa.recovery_completed', true, request, {}, tx);
      return admins[0];
    });
  }

  static async forgotPassword(email: string, context: PlatformSecurityContext) {
    const sql = getDbClient();
    const rows = await sql`
      SELECT id, email, is_active FROM platform_admins WHERE LOWER(email) = LOWER(${email}) LIMIT 1
    `;
    const admin = rows[0];
    if (!admin?.is_active) {
      await this.securityEvent(admin?.id || null, 'password.reset_requested', false, context);
      return { accepted: true };
    }
    const rawToken = crypto.randomBytes(32).toString('base64url');
    await sql.begin(async (tx: any) => {
      await tx`
        UPDATE platform_auth_tokens SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP)
        WHERE platform_admin_id = ${admin.id} AND purpose = 'password_reset' AND used_at IS NULL
      `;
      await tx`
        INSERT INTO platform_auth_tokens (platform_admin_id, purpose, token_hash, expires_at)
        VALUES (${admin.id}, 'password_reset', ${this.hash(rawToken)}, CURRENT_TIMESTAMP + INTERVAL '1 hour')
      `;
      await this.securityEvent(admin.id, 'password.reset_requested', true, context, {}, tx);
    });
    const link = `${env.APP_WEB_URL}/platform/reset-password?token=${encodeURIComponent(rawToken)}`;
    const delivery = await PlatformEmailService.queue(admin.email, 'platform_password_reset', link);
    return {
      accepted: true,
      delivery_status: delivery.status,
      ...(env.NODE_ENV !== 'production' ? { reset_token: rawToken } : {}),
    };
  }

  static async resetPassword(rawToken: string, password: string, context: PlatformSecurityContext) {
    const passwordHash = await bcrypt.hash(password, 12);
    const sql = getDbClient();
    await sql.begin(async (tx: any) => {
      const rows = await tx`
        SELECT t.id, t.platform_admin_id, t.expires_at, t.used_at, a.is_active
        FROM platform_auth_tokens t JOIN platform_admins a ON a.id = t.platform_admin_id
        WHERE t.token_hash = ${this.hash(rawToken)} AND t.purpose = 'password_reset' FOR UPDATE
      `;
      const token = rows[0];
      if (!token || token.used_at || !token.is_active || new Date(token.expires_at).getTime() <= Date.now()) {
        throw new Error('Platform password-reset token is invalid or expired.');
      }
      await tx`
        UPDATE platform_admins SET password_hash = ${passwordHash}, password_changed_at = CURRENT_TIMESTAMP,
          failed_login_attempts = 0, locked_until = NULL, auth_version = auth_version + 1,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${token.platform_admin_id}
      `;
      await tx`UPDATE platform_auth_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ${token.id}`;
      await tx`
        UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
        WHERE platform_admin_id = ${token.platform_admin_id} AND revoked_at IS NULL
      `;
      await this.securityEvent(token.platform_admin_id, 'password.reset_completed', true, context, {}, tx);
    });
  }

  static async changePassword(
    adminId: string, currentPassword: string, newPassword: string, context: PlatformSecurityContext,
  ) {
    const sql = getDbClient();
    const rows = await sql`SELECT password_hash FROM platform_admins WHERE id = ${adminId} AND is_active = TRUE`;
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      await this.securityEvent(adminId, 'password.change', false, context);
      throw new Error('Current password is incorrect.');
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await sql.begin(async (tx: any) => {
      await tx`
        UPDATE platform_admins SET password_hash = ${passwordHash}, password_changed_at = CURRENT_TIMESTAMP,
          auth_version = auth_version + 1, failed_login_attempts = 0, locked_until = NULL,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${adminId}
      `;
      await tx`
        UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
        WHERE platform_admin_id = ${adminId} AND revoked_at IS NULL
      `;
      await this.securityEvent(adminId, 'password.change', true, context, {}, tx);
    });
  }

  static async getSecurityProfile(adminId: string) {
    const sql = getDbClient();
    const rows = await sql`
      SELECT password_changed_at, failed_login_attempts, locked_until, mfa_reset_required
      FROM platform_admins WHERE id = ${adminId}
    `;
    if (!rows[0]) throw new Error('Platform administrator was not found.');
    return {
      password_changed_at: rows[0].password_changed_at,
      failed_login_attempts: Number(rows[0].failed_login_attempts),
      locked_until: rows[0].locked_until,
      mfa_required: true,
      mfa_reset_required: Boolean(rows[0].mfa_reset_required),
    };
  }

  static async listSessions(adminId: string) {
    const sql = getDbClient();
    return sql`
      SELECT id, jti, created_at, last_used_at, expires_at, revoked_at,
        ip_address, user_agent, device_name
      FROM platform_refresh_tokens WHERE platform_admin_id = ${adminId}
      ORDER BY created_at DESC LIMIT 100
    `;
  }

  static async revokeSession(adminId: string, sessionId: string, context: PlatformSecurityContext) {
    const sql = getDbClient();
    const rows = await sql`
      UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
      WHERE id = ${sessionId} AND platform_admin_id = ${adminId} AND revoked_at IS NULL
      RETURNING id, jti
    `;
    if (!rows.length) throw new Error('Active platform session was not found.');
    await this.securityEvent(adminId, 'session.revoked', true, context, { session_id: sessionId });
    return rows[0];
  }

  static async logoutAllSessions(adminId: string, context: PlatformSecurityContext) {
    const sql = getDbClient();
    const rows = await sql`
      UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
      WHERE platform_admin_id = ${adminId} AND revoked_at IS NULL RETURNING id
    `;
    await this.securityEvent(adminId, 'session.logout_all', true, context, { revoked_sessions: rows.length });
  }

  static async listSecurityEvents(adminId: string) {
    const sql = getDbClient();
    return sql`
      SELECT id, event_type, success, ip_address, user_agent, request_id, metadata, created_at
      FROM platform_auth_events WHERE platform_admin_id = ${adminId}
      ORDER BY created_at DESC LIMIT 100
    `;
  }

  static async listTenants(adminId: string, pagination: PaginationDto) {
    const offset = (pagination.page - 1) * pagination.limit;
    const rows: any[] = await this.platformQuery(adminId, (sql) => sql`SELECT * FROM platform_list_tenants(${pagination.search}, ${pagination.limit}, ${offset})`);
    return { tenants: rows, page: pagination.page, limit: pagination.limit, total: Number(rows[0]?.total_count || 0) };
  }

  static async getTenant(adminId: string, tenantId: string) {
    const rows: any[] = await this.platformQuery(adminId, (sql) => sql`SELECT * FROM platform_get_tenant(${tenantId})`);
    if (!rows.length) throw new Error('Tenant was not found.');
    return rows[0];
  }

  private static async auditTenant(tenantId: string, context: PlatformAuditContext, action: string, previous: unknown, next: unknown, reason: string) {
    await withTenantContext(tenantId, async (sql: any) => sql`
      INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, target_type, target_id, previous_state, new_state, ip_address, request_id, reason)
      VALUES (${tenantId}, 'platform_admin', ${context.adminId}, ${action}, 'tenant', ${tenantId}, ${sql.json(previous)}, ${sql.json(next)}, ${context.ipAddress || null}, ${context.requestId || null}, ${reason})
    `);
  }

  static async setTenantStatus(tenantId: string, dto: PlatformTenantStatusDto, context: PlatformAuditContext) {
    const previous = await this.getTenant(context.adminId, tenantId);
    const rows: any[] = await this.platformQuery(context.adminId, (sql) => sql`SELECT * FROM platform_set_tenant_status(${tenantId}, ${dto.status}, ${dto.reason})`);
    if (!rows.length) throw new Error('Tenant was not found.');
    if (dto.status !== 'active') {
      await withTenantContext(tenantId, async (sql) => {
        await sql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE revoked_at IS NULL`;
        await sql`UPDATE api_keys SET is_active = FALSE, revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE revoked_at IS NULL`;
      });
    }
    await this.auditTenant(tenantId, context, `tenant.${dto.status}`, previous, rows[0], dto.reason);
    return rows[0];
  }

  static async setTenantPlan(tenantId: string, dto: PlatformTenantPlanDto, context: PlatformAuditContext) {
    const previous = await this.getTenant(context.adminId, tenantId);
    const rows: any[] = await this.platformQuery(context.adminId, (sql) => sql`SELECT * FROM platform_set_tenant_plan(${tenantId}, ${dto.plan_tier})`);
    if (!rows.length) throw new Error('Tenant was not found.');
    await this.auditTenant(tenantId, context, 'tenant.plan_changed', previous, rows[0], dto.reason);
    return rows[0];
  }

  static async listAuditLogs(adminId: string, query: PlatformAuditQueryDto) {
    const offset = (query.page - 1) * query.limit;
    const rows: any[] = await this.platformQuery(adminId, (sql) => sql`
      SELECT * FROM platform_search_audit_logs(
        ${query.tenant_id || null}, ${query.actor_type || ''}, ${query.action}, ${query.search},
        ${query.limit}, ${offset}
      )
    `);
    return { audit_logs: rows, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
  }

  static async usageBreakdown(adminId: string, from: Date, to: Date, tenantId?: string) {
    const rows: any[] = await this.platformQuery(adminId, (sql) => sql`
      SELECT * FROM platform_usage_breakdown(${from}, ${to}, ${tenantId || null})
    `);
    return { from: from.toISOString(), to: to.toISOString(), breakdown: rows };
  }

  static async overview(adminId: string) {
    return this.platformQuery(adminId, async (sql) => {
      const [tenants, activity, failures] = await Promise.all([
        sql`SELECT * FROM platform_overview_tenant_counts()`,
        sql`SELECT * FROM platform_overview_activity()`,
        sql`SELECT COUNT(*)::int AS count FROM usage_request_ledger WHERE status IN ('provider_error','invalid_output') AND created_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'`,
      ]);
      const row = tenants[0] || {}; const usage = activity[0] || {};
      const retrieval = RetrievalService.health();
      const realtime = RealtimeHub.health();
      const outbox = RealtimeOutboxWorker.health();
      const lifecycle = Module5LifecycleWorker.health();
      const services = [
        { name: 'API', status: 'ok', detail: 'Request handling is active' },
        { name: 'Retrieval', status: retrieval.status === 'ok' ? 'ok' : 'degraded', detail: retrieval.circuit === 'open' ? 'Circuit breaker open' : 'Configured' },
        { name: 'Realtime', status: realtime.status === 'ok' ? 'ok' : 'degraded', detail: `${realtime.active_connections} active connections` },
        { name: 'Realtime outbox', status: outbox.terminal_failure_count > 0 ? 'degraded' : 'ok', detail: `${outbox.pending_count} pending events` },
        { name: 'Conversation worker', status: lifecycle.failed_cycles > 0 ? 'degraded' : 'ok', detail: `${lifecycle.failed_cycles} failed cycles` },
      ];
      return { contract_version: 'platform-overview-v1', generated_at: new Date().toISOString(), window: '24h', tenants: { total: Number(row.total || 0), active: Number(row.active || 0), suspended: Number(row.suspended || 0), closed: Number(row.closed || 0) }, activity: { requests: Number(usage.requests || 0), completed: Number(usage.completed || 0), failed: Number(usage.failed || failures[0]?.count || 0), average_latency_ms: Number(usage.average_latency_ms || 0) }, services };
    });
  }

  static async failedRequests(adminId: string) {
    return this.platformQuery(adminId, (sql) => sql`SELECT * FROM platform_failed_request_inspector(50)`);
  }

  static async listPlans(adminId: string) {
    return this.platformQuery(adminId, async (sql) => {
      try {
        return await sql`
          SELECT c.plan_tier, c.display_name, c.description, c.status, c.trial_days, c.features, c.display_order,
            e.max_users, e.max_api_keys, e.max_documents, e.storage_bytes, e.requests_per_minute, e.monthly_messages,
            p.currency, p.monthly_price, p.annual_price, p.effective_from
          FROM platform_plan_catalog c JOIN plan_entitlements e ON e.plan_tier = c.plan_tier
          LEFT JOIN platform_plan_prices p ON p.plan_tier = c.plan_tier AND p.effective_to IS NULL
          ORDER BY c.display_order, c.plan_tier
        `;
      } catch (error: any) {
        // Allow existing installations to read technical plans while 0062 is pending.
        const missingCatalog = error?.code === '42P01' || error?.code === '42501'
          || /platform_plan_catalog|platform_plan_prices/i.test(String(error?.message || error));
        if (!missingCatalog) throw error;
        const rows: any[] = await sql`SELECT plan_tier, max_users, max_api_keys, max_documents, storage_bytes, requests_per_minute, monthly_messages, features FROM plan_entitlements ORDER BY plan_tier`;
        return rows.map((row) => ({ ...row, display_name: row.plan_tier, description: '', status: 'active', trial_days: 0, display_order: 0, currency: null, monthly_price: null, annual_price: null, effective_from: null }));
      }
    });
  }

  static async createPlan(dto: any, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      const existing = await sql`SELECT 1 FROM plan_entitlements WHERE plan_tier = ${dto.plan_tier}`;
      if (existing.length) throw new Error('Plan tier already exists.');
      await sql`INSERT INTO plan_entitlements (plan_tier,max_users,max_api_keys,max_documents,storage_bytes,requests_per_minute,monthly_messages,features) VALUES (${dto.plan_tier},${dto.max_users},${dto.max_api_keys},${dto.max_documents},${dto.storage_bytes},${dto.requests_per_minute},${dto.monthly_messages},${sql.json(dto.features)})`;
      await sql`INSERT INTO platform_plan_catalog (plan_tier,display_name,description,status,trial_days,features,display_order) VALUES (${dto.plan_tier},${dto.display_name},${dto.description},${dto.status},${dto.trial_days},${sql.json(dto.features)},${dto.display_order})`;
      await sql`INSERT INTO platform_plan_prices (plan_tier,currency,monthly_price,annual_price,created_by) VALUES (${dto.plan_tier},${dto.currency},${dto.monthly_price},${dto.annual_price},${context.adminId})`;
      await this.auditStaff(sql, context, 'plan.created', 'plan', null, null, { plan_tier: dto.plan_tier, display_name: dto.display_name, status: dto.status, currency: dto.currency }, dto.reason);
      return (await sql`SELECT plan_tier, display_name, status FROM platform_plan_catalog WHERE plan_tier = ${dto.plan_tier}`)[0];
    });
  }

  static async getTenantSubscription(adminId: string, tenantId: string) {
    return this.platformQuery(adminId, async (sql) => (await sql`SELECT id, tenant_id, plan_tier, status, trial_started_at, trial_ends_at, trial_reason, created_at, updated_at FROM tenant_subscriptions WHERE tenant_id=${tenantId} AND status IN ('trialing','active') ORDER BY created_at DESC LIMIT 1`)[0] || null);
  }

  static async grantTenantTrial(tenantId: string, dto: { plan_tier: string; days: number; reason: string }, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      const plan = await sql`SELECT plan_tier FROM plan_entitlements WHERE plan_tier=${dto.plan_tier}`;
      if (!plan.length) throw new Error('Plan tier was not found.');
      await sql`UPDATE tenant_subscriptions SET status='canceled', updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND status IN ('trialing','active')`;
      const rows = await sql`INSERT INTO tenant_subscriptions (tenant_id,plan_tier,status,trial_started_at,trial_ends_at,granted_by,trial_reason) VALUES (${tenantId},${dto.plan_tier},'trialing',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP + (${dto.days} || ' days')::interval,${context.adminId},${dto.reason}) RETURNING id,tenant_id,plan_tier,status,trial_started_at,trial_ends_at,trial_reason`;
      await this.auditTenant(tenantId, context, 'tenant.trial_granted', null, rows[0], dto.reason);
      return rows[0];
    });
  }

  static async extendTenantTrial(tenantId: string, days: number, reason: string, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      const rows = await sql`UPDATE tenant_subscriptions SET trial_ends_at = GREATEST(trial_ends_at, CURRENT_TIMESTAMP) + (${days} || ' days')::interval, updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND status='trialing' RETURNING id,tenant_id,plan_tier,status,trial_started_at,trial_ends_at,trial_reason`;
      if (!rows.length) throw new Error('An active trial was not found.');
      await this.auditTenant(tenantId, context, 'tenant.trial_extended', null, rows[0], reason);
      return rows[0];
    });
  }

  static async endTenantTrial(tenantId: string, reason: string, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      const rows = await sql`UPDATE tenant_subscriptions SET status='canceled', updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND status='trialing' RETURNING id,tenant_id,plan_tier,status,trial_started_at,trial_ends_at,trial_reason`;
      if (!rows.length) throw new Error('An active trial was not found.');
      await this.auditTenant(tenantId, context, 'tenant.trial_ended', null, rows[0], reason);
      return rows[0];
    });
  }

  static async convertTenantTrial(tenantId: string, reason: string, context: PlatformAuditContext) {
    return this.platformQuery(context.adminId, async (sql) => {
      const rows = await sql`UPDATE tenant_subscriptions SET status='active', current_period_start=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND status='trialing' RETURNING id,tenant_id,plan_tier,status,trial_started_at,trial_ends_at,trial_reason`;
      if (!rows.length) throw new Error('An active trial was not found.');
      await this.auditTenant(tenantId, context, 'tenant.trial_converted', null, rows[0], reason);
      return rows[0];
    });
  }
}
