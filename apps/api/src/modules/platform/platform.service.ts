import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
  getDbClient, PaginationDto, PlatformJwtPayload, PlatformLoginDto,
  PlatformTenantPlanDto, PlatformTenantStatusDto, TokenPair, withTenantContext,
} from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { verifyTotpCode } from '../../security/totp.js';

interface PlatformAuditContext { adminId: string; ipAddress?: string; requestId?: string; }

export class PlatformService {
  private static accessSecret() { return env.PLATFORM_JWT_SECRET || env.JWT_SECRET; }
  private static refreshSecret() { return env.PLATFORM_JWT_REFRESH_SECRET || env.JWT_REFRESH_SECRET; }
  private static hash(token: string) { return crypto.createHash('sha256').update(token).digest('hex'); }

  static async login(dto: PlatformLoginDto) {
    const sql = getDbClient();
    const rows = await sql`SELECT id, email, password_hash, role, mfa_secret, is_active, auth_version FROM platform_admins WHERE LOWER(email) = LOWER(${dto.email}) LIMIT 1`;
    const admin = rows[0];
    if (!admin || !admin.is_active || !(await bcrypt.compare(dto.password, admin.password_hash))) {
      throw new Error('Invalid platform administrator credentials.');
    }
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

  static async listAuditLogs(adminId: string, tenantId: string | null, pagination: PaginationDto) {
    const offset = (pagination.page - 1) * pagination.limit;
    const rows: any[] = await this.platformQuery(adminId, (sql) => sql`SELECT * FROM platform_list_audit_logs(${tenantId}, ${pagination.limit}, ${offset})`);
    return { audit_logs: rows, page: pagination.page, limit: pagination.limit, total: Number(rows[0]?.total_count || 0) };
  }
}
