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
import { generateTotpSecret, verifyTotpCode } from '../../security/totp.js';
import { PlatformEmailService } from './platform-email.service.js';

interface PlatformAuditContext { adminId: string; ipAddress?: string; requestId?: string; }

export class PlatformService {
  private static accessSecret() { return env.PLATFORM_JWT_SECRET || env.JWT_SECRET; }
  private static refreshSecret() { return env.PLATFORM_JWT_REFRESH_SECRET || env.JWT_REFRESH_SECRET; }
  private static hash(token: string) { return crypto.createHash('sha256').update(token).digest('hex'); }

  static async login(dto: PlatformLoginDto) {
    const sql = getDbClient();
    const rows = await sql`SELECT id, email, password_hash, role, mfa_secret, is_active, auth_version, mfa_reset_required FROM platform_admins WHERE LOWER(email) = LOWER(${dto.email}) LIMIT 1`;
    const admin = rows[0];
    if (!admin || !admin.is_active || !(await bcrypt.compare(dto.password, admin.password_hash))) {
      throw new Error('Invalid platform administrator credentials.');
    }
    if (admin.mfa_reset_required) throw new Error('MFA recovery must be completed before sign-in.');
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

  static async verifyMfa(challengeToken: string, code: string): Promise<TokenPair> {
    let decoded: PlatformJwtPayload;
    try {
      decoded = jwt.verify(challengeToken, this.accessSecret(), {
        algorithms: ['HS256'], issuer: env.PLATFORM_JWT_ISSUER, audience: env.PLATFORM_JWT_AUDIENCE,
      }) as PlatformJwtPayload;
      if (decoded.tokenType !== 'mfa_challenge') throw new Error('Wrong token type.');
    } catch { throw new Error('MFA challenge is invalid or expired.'); }
    const sql = getDbClient();
    const result = await sql.begin(async (tx: any) => {
      const rows = await tx`
        SELECT a.id, a.email, a.role, a.mfa_secret, a.is_active, a.auth_version, c.id AS challenge_id
        FROM platform_mfa_challenges c JOIN platform_admins a ON a.id = c.platform_admin_id
        WHERE c.platform_admin_id = ${decoded.platformAdminId} AND c.jti = ${decoded.jti}
          AND c.used_at IS NULL AND c.expires_at > CURRENT_TIMESTAMP
        FOR UPDATE
      `;
      const admin = rows[0];
      if (!admin || !admin.is_active || Number(admin.auth_version) !== decoded.authVersion || !verifyTotpCode(admin.mfa_secret, code)) {
        return { status: 'invalid' as const };
      }
      const pair = this.buildPair(admin);
      await tx`UPDATE platform_mfa_challenges SET used_at = CURRENT_TIMESTAMP WHERE id = ${admin.challenge_id}`;
      await tx`
        INSERT INTO platform_refresh_tokens (platform_admin_id, token_hash, jti, expires_at)
        VALUES (${admin.id}, ${pair.refreshHash}, ${pair.refreshJti}, ${pair.refreshExpiresAt})
      `;
      await tx`UPDATE platform_admins SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ${admin.id}`;
      return { status: 'ok' as const, pair };
    });
    if (result.status !== 'ok') throw new Error('MFA verification failed.');
    return { access_token: result.pair.access_token, refresh_token: result.pair.refresh_token };
  }

  static async refresh(rawToken: string): Promise<TokenPair> {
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
      await tx`UPDATE platform_refresh_tokens SET revoked_at = CURRENT_TIMESTAMP, replaced_by_jti = ${pair.refreshJti} WHERE id = ${session.id}`;
      await tx`INSERT INTO platform_refresh_tokens (platform_admin_id, token_hash, jti, expires_at) VALUES (${session.admin_id}, ${pair.refreshHash}, ${pair.refreshJti}, ${pair.refreshExpiresAt})`;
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
    const accessToken = jwt.sign({ ...identity, tokenType: 'platform_access', jti: crypto.randomUUID() }, this.accessSecret(), { ...options, expiresIn: env.PLATFORM_JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
    const refreshToken = jwt.sign({ ...identity, tokenType: 'platform_refresh', jti: refreshJti }, this.refreshSecret(), { ...options, expiresIn: env.PLATFORM_JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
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
    targetId: string, previous: unknown, next: unknown, reason: string,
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
          VALUES (${dto.email}, ${dto.full_name}, ${dto.role}, ${tokenHash}, ${mfaSecret}, ${context.adminId}, ${expiresAt})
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
    const invitation: any = await this.platformQuery(context.adminId, async (sql) => {
      const rows = await sql`
        UPDATE platform_admin_invitations SET token_hash = ${tokenHash}, mfa_secret = ${mfaSecret},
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
    return {
      email: invitation.email,
      full_name: invitation.full_name,
      role: invitation.role,
      mfa_secret: invitation.mfa_secret,
      otpauth_url: this.otpAuthUrl(invitation.email, invitation.mfa_secret),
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
      if (!verifyTotpCode(invitation.mfa_secret, dto.code)) throw new Error('MFA verification failed.');
      const existing = await tx`SELECT id FROM platform_admins WHERE LOWER(email) = LOWER(${invitation.email}) LIMIT 1`;
      if (existing.length) throw new Error('A platform administrator with that email already exists.');
      const admins = await tx`
        INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret)
        VALUES (${invitation.email}, ${passwordHash}, ${invitation.full_name}, ${invitation.role}, ${invitation.mfa_secret})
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
        VALUES (${targetId}, ${tokenHash}, ${mfaSecret}, ${context.adminId}, CURRENT_TIMESTAMP + INTERVAL '1 hour')
      `;
      await sql`
        UPDATE platform_admins SET mfa_reset_required = TRUE, auth_version = auth_version + 1,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${targetId}
      `;
      await sql`UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${targetId} AND revoked_at IS NULL`;
      await sql`UPDATE platform_mfa_challenges SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${targetId} AND used_at IS NULL`;
      await this.auditStaff(sql, context, 'platform_admin.mfa_reset_requested', 'platform_admin', targetId, targets[0], { ...targets[0], mfa_reset_required: true }, reason);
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
    return {
      email: reset.email,
      full_name: reset.full_name,
      mfa_secret: reset.mfa_secret,
      otpauth_url: this.otpAuthUrl(reset.email, reset.mfa_secret),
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
      if (!verifyTotpCode(reset.mfa_secret, dto.code)) throw new Error('MFA verification failed.');
      const admins = await tx`
        UPDATE platform_admins SET mfa_secret = ${reset.mfa_secret}, mfa_reset_required = FALSE,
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
      return admins[0];
    });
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
}
