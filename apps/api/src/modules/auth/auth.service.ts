import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import {
  AuthResponse,
  CreateApiKeyDto,
  getDbClient,
  JwtPayload,
  LoginDto,
  RegisterTenantDto,
  TokenPair,
  withTenantContext,
} from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { AccountSecurityService, SecurityContext } from '../account/account-security.service.js';
import { decryptSecret } from '../../security/secret-encryption.js';
import { verifyTotpCode } from '../../security/totp.js';

type TokenIdentity = Omit<JwtPayload, 'tokenType' | 'jti' | 'sessionJti'>;

interface BuiltTokenPair extends TokenPair {
  refreshJti: string;
  refreshHash: string;
  refreshExpiresAt: Date;
}

export class AuthService {
  static async registerTenant(dto: RegisterTenantDto, context: SecurityContext = {}): Promise<AuthResponse> {
    const sql = getDbClient();

    const existingTenant = await sql`SELECT tenant_domain_exists(${dto.domain}) AS exists`;
    const existingUser = await sql`SELECT id FROM get_auth_user_by_email(${dto.email})`;
    if (existingTenant[0]?.exists || existingUser.length > 0) {
      throw new Error('Unable to register with the provided company or account details.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const tenantId = crypto.randomUUID();

    let result;
    try {
      result = await sql.begin(async (tx: any) => {
        await tx`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;

        const tenantRows = await tx`
          INSERT INTO tenants (id, name, domain, vertical, plan_tier)
          VALUES (${tenantId}, ${dto.company_name}, ${dto.domain}, ${dto.vertical}, 'starter')
          RETURNING id, name, domain, vertical, plan_tier, custom_branding, status, auth_version
        `;
        const tenant = tenantRows[0];

        const userRows = await tx`
          INSERT INTO users (tenant_id, email, password_hash, full_name, role)
          VALUES (${tenant.id}, ${dto.email}, ${passwordHash}, ${dto.full_name}, 'owner')
          RETURNING id, email, full_name, role, auth_version
        `;

        return { tenant, user: userRows[0] };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new Error('Unable to register with the provided company or account details.');
      }
      throw error;
    }

    const tokens = await this.issueTokens({
      userId: result.user.id,
      tenantId: result.tenant.id,
      email: result.user.email,
      role: result.user.role,
      planTier: result.tenant.plan_tier,
      userAuthVersion: result.user.auth_version,
      tenantAuthVersion: result.tenant.auth_version,
      emailVerified: false,
    }, context);

    return {
      ...tokens,
      tenant: result.tenant as AuthResponse['tenant'],
      user: result.user as AuthResponse['user'],
    };
  }

  static async loginUser(dto: LoginDto, context: SecurityContext = {}): Promise<AuthResponse | { mfa_required: true; challenge_token: string }> {
    const sql = getDbClient();
    const users = await sql`SELECT * FROM get_auth_user_by_email(${dto.email})`;

    if (users.length === 0) {
      throw new Error('Invalid email or password credentials.');
    }

    const user = users[0];
    if (!user.is_active) {
      throw new Error('Account has been deactivated. Please contact support.');
    }
    if (user.tenant_status !== 'active') {
      throw new Error('Company access is currently suspended or closed.');
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      await AccountSecurityService.event(user.tenant_id, user.id, 'login.locked', false, context);
      throw new Error('Account is temporarily locked. Try again later.');
    }

    if (!(await bcrypt.compare(dto.password, user.password_hash))) {
      await withTenantContext(user.tenant_id, async (sql) => sql`
        UPDATE users SET failed_login_attempts = failed_login_attempts + 1,
          locked_until = CASE WHEN failed_login_attempts + 1 >= 5 THEN CURRENT_TIMESTAMP + INTERVAL '15 minutes' ELSE locked_until END,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${user.id}
      `);
      await AccountSecurityService.event(user.tenant_id, user.id, 'login.password', false, context);
      throw new Error('Invalid email or password credentials.');
    }

    if (env.REQUIRE_EMAIL_VERIFICATION && !user.email_verified_at) {
      await AccountSecurityService.event(user.tenant_id, user.id, 'login.email_unverified', false, context);
      throw new Error('Email verification is required before signing in.');
    }

    await withTenantContext(user.tenant_id, async (sql) => sql`UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ${user.id}`);

    if (user.mfa_enabled) {
      const challenge = crypto.randomBytes(32).toString('base64url');
      await withTenantContext(user.tenant_id, async (sql) => {
        await sql`UPDATE auth_tokens SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP) WHERE user_id = ${user.id} AND purpose = 'mfa_login' AND used_at IS NULL`;
        await sql`INSERT INTO auth_tokens (tenant_id, user_id, purpose, token_hash, expires_at) VALUES (${user.tenant_id}, ${user.id}, 'mfa_login', ${AccountSecurityService.hash(challenge)}, CURRENT_TIMESTAMP + INTERVAL '5 minutes')`;
      });
      await AccountSecurityService.event(user.tenant_id, user.id, 'mfa.challenge', true, context);
      return { mfa_required: true, challenge_token: challenge };
    }

    const tokens = await this.issueTokens({
      userId: user.id,
      tenantId: user.tenant_id,
      email: user.email,
      role: user.role,
      planTier: user.tenant_plan_tier,
      userAuthVersion: user.user_auth_version,
      tenantAuthVersion: user.tenant_auth_version,
      emailVerified: Boolean(user.email_verified_at),
    }, context);

    return {
      ...tokens,
      tenant: {
        id: user.tenant_id,
        name: user.tenant_name,
        domain: user.tenant_domain,
        vertical: user.tenant_vertical,
        plan_tier: user.tenant_plan_tier,
        custom_branding: user.tenant_custom_branding,
        status: user.tenant_status,
      },
      user: {
        id: user.id,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
      },
    };
  }

  static async verifyUserMfa(challengeToken: string, code: string, context: SecurityContext = {}): Promise<AuthResponse> {
    const sql = getDbClient();
    const tokens = await sql`SELECT * FROM get_auth_token_context(${AccountSecurityService.hash(challengeToken)}, 'mfa_login')`;
    const token = tokens[0];
    if (!token || token.used_at || new Date(token.expires_at).getTime() <= Date.now()) throw new Error('MFA challenge is invalid or expired.');
    const result = await withTenantContext(token.tenant_id, async (tenantSql) => {
      const rows = await tenantSql`
        SELECT a.id AS token_id, u.id, u.email, u.full_name, u.role, u.is_active, u.auth_version AS user_auth_version,
          u.email_verified_at, u.mfa_enabled, u.mfa_secret_encrypted, t.id AS tenant_id, t.name AS tenant_name,
          t.domain AS tenant_domain, t.vertical AS tenant_vertical, t.plan_tier, t.custom_branding,
          t.status AS tenant_status, t.auth_version AS tenant_auth_version
        FROM auth_tokens a JOIN users u ON u.id = a.user_id JOIN tenants t ON t.id = a.tenant_id
        WHERE a.id = ${token.id} AND a.used_at IS NULL AND a.expires_at > CURRENT_TIMESTAMP FOR UPDATE OF a
      `;
      const user = rows[0];
      if (!user || !user.is_active || user.tenant_status !== 'active' || !user.mfa_enabled ||
        !verifyTotpCode(decryptSecret(user.mfa_secret_encrypted), code)) return null;
      await tenantSql`UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ${token.id}`;
      return user;
    });
    if (!result) {
      await AccountSecurityService.event(token.tenant_id, token.user_id, 'mfa.login', false, context);
      throw new Error('MFA verification failed.');
    }
    const tokensPair = await this.issueTokens({ userId: result.id, tenantId: result.tenant_id, email: result.email,
      role: result.role, planTier: result.plan_tier, userAuthVersion: Number(result.user_auth_version),
      tenantAuthVersion: Number(result.tenant_auth_version), emailVerified: Boolean(result.email_verified_at) }, context);
    await AccountSecurityService.event(result.tenant_id, result.id, 'mfa.login', true, context);
    return { ...tokensPair, tenant: { id: result.tenant_id, name: result.tenant_name, domain: result.tenant_domain,
      vertical: result.tenant_vertical, plan_tier: result.plan_tier, custom_branding: result.custom_branding, status: result.tenant_status },
      user: { id: result.id, email: result.email, full_name: result.full_name, role: result.role } };
  }

  static async googleAuth(idToken: string, context: SecurityContext = {}): Promise<AuthResponse> {
    const sql = getDbClient();
    if (!env.GOOGLE_CLIENT_ID) {
      throw new Error('Google Authentication is not configured.');
    }

    let googlePayload: { email: string; name: string };
    try {
      const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
      const ticket = await client.verifyIdToken({
        idToken,
        audience: env.GOOGLE_CLIENT_ID,
      });
      const payload = ticket.getPayload();

      if (!payload?.email || payload.email_verified !== true) {
        throw new Error('Google account email is missing or unverified.');
      }

      googlePayload = {
        email: payload.email.trim().toLowerCase(),
        name: payload.name?.trim() || payload.email.split('@')[0],
      };
    } catch {
      throw new Error('Invalid Google ID Token.');
    }

    const existingUsers = await sql`SELECT * FROM get_auth_user_by_email(${googlePayload.email})`;
    if (existingUsers.length > 0) {
      const user = existingUsers[0];
      if (!user.is_active) {
        throw new Error('Account has been deactivated. Please contact support.');
      }
      if (user.tenant_status !== 'active') {
        throw new Error('Company access is currently suspended or closed.');
      }
      if (!user.email_verified_at) {
        await withTenantContext(user.tenant_id, async (tenantSql) => tenantSql`UPDATE users SET email_verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ${user.id}`);
      }

      const tokens = await this.issueTokens({
        userId: user.id,
        tenantId: user.tenant_id,
        email: user.email,
        role: user.role,
        planTier: user.tenant_plan_tier,
        userAuthVersion: user.user_auth_version,
        tenantAuthVersion: user.tenant_auth_version,
        emailVerified: true,
      }, context);

      return {
        ...tokens,
        tenant: {
          id: user.tenant_id,
          name: user.tenant_name,
          domain: user.tenant_domain,
          vertical: user.tenant_vertical,
          plan_tier: user.tenant_plan_tier,
          custom_branding: user.tenant_custom_branding,
          status: user.tenant_status,
        },
        user: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
        },
      };
    }

    const tenantId = crypto.randomUUID();
    const localPart = googlePayload.email.split('@')[0].replace(/[^a-z0-9-]/g, '-').slice(0, 40);
    const companyDomain = `${localPart}-${tenantId.slice(0, 8)}.workspace.local`;
    const companyName = `${googlePayload.name}'s Workspace`;
    const dummyPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);

    const result = await sql.begin(async (tx: any) => {
      await tx`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;

      const tenantRows = await tx`
        INSERT INTO tenants (id, name, domain, vertical, plan_tier)
        VALUES (${tenantId}, ${companyName}, ${companyDomain}, 'ecommerce', 'starter')
        RETURNING id, name, domain, vertical, plan_tier, custom_branding, status, auth_version
      `;
      const tenant = tenantRows[0];

      const userRows = await tx`
        INSERT INTO users (tenant_id, email, password_hash, full_name, role, email_verified_at)
        VALUES (${tenant.id}, ${googlePayload.email}, ${dummyPasswordHash}, ${googlePayload.name}, 'owner', CURRENT_TIMESTAMP)
        RETURNING id, email, full_name, role, auth_version
      `;

      return { tenant, user: userRows[0] };
    });

    const tokens = await this.issueTokens({
      userId: result.user.id,
      tenantId: result.tenant.id,
      email: result.user.email,
      role: result.user.role,
      planTier: result.tenant.plan_tier,
      userAuthVersion: result.user.auth_version,
      tenantAuthVersion: result.tenant.auth_version,
      emailVerified: true,
    }, context);

    return {
      ...tokens,
      tenant: result.tenant as AuthResponse['tenant'],
      user: result.user as AuthResponse['user'],
    };
  }

  static async createApiKey(tenantId: string, dto: CreateApiKeyDto) {
    const rawSecret = crypto.randomBytes(32).toString('hex');
    const keyPrefix = `tpk_live_${rawSecret.substring(0, 8)}`;
    const fullApiKey = `${keyPrefix}_${rawSecret}`;
    const keyHash = this.hashToken(fullApiKey);
    const expiresAt = new Date(Date.now() + dto.expires_in_days * 24 * 60 * 60 * 1000);

    const rows = await withTenantContext(tenantId, async (sql: any) => {
      const limits = await sql`
        SELECT p.max_api_keys,
          (SELECT COUNT(*) FROM api_keys k WHERE k.tenant_id = ${tenantId} AND k.is_active AND k.revoked_at IS NULL) AS current_count
        FROM tenants t LEFT JOIN LATERAL (SELECT plan_tier FROM tenant_subscriptions WHERE tenant_id=t.id AND status IN ('trialing','active') ORDER BY created_at DESC LIMIT 1) s ON TRUE JOIN plan_entitlements p ON p.plan_tier=COALESCE(s.plan_tier,t.plan_tier)
        WHERE t.id = ${tenantId}
      `;
      if (!limits[0] || Number(limits[0].current_count) >= Number(limits[0].max_api_keys)) {
        throw new Error('The company API-key limit has been reached.');
      }
      return sql`
        INSERT INTO api_keys (tenant_id, key_hash, key_prefix, name, permissions, expires_at)
        VALUES (${tenantId}, ${keyHash}, ${keyPrefix}, ${dto.name}, ${sql.json(dto.permissions)}, ${expiresAt})
        RETURNING id, key_prefix, name, permissions, expires_at, created_at
      `;
    });

    return {
      id: rows[0].id,
      api_key: fullApiKey,
      key_prefix: rows[0].key_prefix,
      name: rows[0].name,
      permissions: rows[0].permissions,
      expires_at: rows[0].expires_at,
      created_at: rows[0].created_at,
    };
  }

  static async listApiKeys(tenantId: string) {
    return withTenantContext(tenantId, async (sql) => sql`
      SELECT id, key_prefix, name, permissions, is_active, expires_at, last_used_at, revoked_at, created_at
      FROM api_keys
      ORDER BY created_at DESC
    `);
  }

  static async revokeApiKey(tenantId: string, apiKeyId: string): Promise<boolean> {
    const rows = await withTenantContext(tenantId, async (sql) => sql`
      UPDATE api_keys
      SET is_active = FALSE, revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
      WHERE id = ${apiKeyId} AND revoked_at IS NULL
      RETURNING id
    `);
    return rows.length === 1;
  }

  static async refreshTokens(rawRefreshToken: string, context: SecurityContext = {}): Promise<TokenPair> {
    const decoded = this.verifyRefreshToken(rawRefreshToken);
    const refreshHash = this.hashToken(rawRefreshToken);

    const result = await withTenantContext(decoded.tenantId, async (sql) => {
      const rows = await sql`
        SELECT rt.id, rt.revoked_at, rt.expires_at, rt.ip_address, rt.user_agent, rt.device_name,
          u.email, u.role, u.is_active,
          u.auth_version AS user_auth_version, t.plan_tier, t.status AS tenant_status,
          t.auth_version AS tenant_auth_version, u.email_verified_at
        FROM refresh_tokens rt
        JOIN users u ON u.id = rt.user_id AND u.tenant_id = rt.tenant_id
        JOIN tenants t ON t.id = rt.tenant_id
        WHERE rt.token_hash = ${refreshHash}
          AND rt.jti = ${decoded.jti}
          AND rt.user_id = ${decoded.userId}
        FOR UPDATE
      `;
      const session = rows[0];

      if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
        await sql`
          UPDATE refresh_tokens
          SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
          WHERE user_id = ${decoded.userId} AND revoked_at IS NULL
        `;
        return { status: 'reuse' as const };
      }

      if (!session.is_active) {
        await sql`
          UPDATE refresh_tokens
          SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
          WHERE user_id = ${decoded.userId} AND revoked_at IS NULL
        `;
        return { status: 'inactive' as const };
      }

      if (
        session.tenant_status !== 'active' ||
        Number(session.user_auth_version) !== decoded.userAuthVersion ||
        Number(session.tenant_auth_version) !== decoded.tenantAuthVersion
      ) {
        await sql`
          UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
          WHERE user_id = ${decoded.userId} AND revoked_at IS NULL
        `;
        return { status: 'authorization_changed' as const };
      }

      const pair = this.buildTokenPair({
        userId: decoded.userId,
        tenantId: decoded.tenantId,
        email: session.email,
        role: session.role,
        planTier: session.plan_tier,
        userAuthVersion: Number(session.user_auth_version),
        tenantAuthVersion: Number(session.tenant_auth_version),
        emailVerified: Boolean(session.email_verified_at),
      });

      const userAgent = context.userAgent ?? session.user_agent ?? null;
      await sql`
        INSERT INTO refresh_tokens (tenant_id, user_id, token_hash, jti, expires_at, ip_address, user_agent, device_name)
        VALUES (${decoded.tenantId}, ${decoded.userId}, ${pair.refreshHash}, ${pair.refreshJti}, ${pair.refreshExpiresAt},
          ${context.ipAddress ?? session.ip_address ?? null}, ${userAgent}, ${this.describeDevice(userAgent) ?? session.device_name ?? null})
      `;
      await sql`
        UPDATE refresh_tokens
        SET revoked_at = CURRENT_TIMESTAMP, replaced_by_jti = ${pair.refreshJti}
        WHERE id = ${session.id}
      `;

      return { status: 'ok' as const, pair };
    });

    if (result.status === 'reuse') {
      throw new Error('Refresh token reuse detected. All active sessions were revoked.');
    }
    if (result.status === 'inactive') {
      throw new Error('Account has been deactivated.');
    }
    if (result.status === 'authorization_changed') {
      throw new Error('Company access or authorization changed. Please sign in again.');
    }

    return {
      access_token: result.pair.access_token,
      refresh_token: result.pair.refresh_token,
    };
  }

  static async logout(rawRefreshToken: string): Promise<void> {
    const decoded = this.verifyRefreshToken(rawRefreshToken);
    const refreshHash = this.hashToken(rawRefreshToken);
    await withTenantContext(decoded.tenantId, async (sql) => {
      await sql`
        UPDATE refresh_tokens
        SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
        WHERE token_hash = ${refreshHash} AND user_id = ${decoded.userId}
      `;
    });
  }

  static async logoutAll(tenantId: string, userId: string): Promise<void> {
    await withTenantContext(tenantId, async (sql) => {
      await sql`
        UPDATE refresh_tokens
        SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
        WHERE user_id = ${userId} AND revoked_at IS NULL
      `;
    });
  }

  private static async issueTokens(identity: TokenIdentity, context: SecurityContext = {}): Promise<TokenPair> {
    const pair = this.buildTokenPair(identity);
    await withTenantContext(identity.tenantId, async (sql) => {
      await sql`
        INSERT INTO refresh_tokens (tenant_id, user_id, token_hash, jti, expires_at, ip_address, user_agent, device_name)
        VALUES (${identity.tenantId}, ${identity.userId}, ${pair.refreshHash}, ${pair.refreshJti}, ${pair.refreshExpiresAt},
          ${context.ipAddress ?? null}, ${context.userAgent ?? null}, ${this.describeDevice(context.userAgent) ?? null})
      `;
    });
    return {
      access_token: pair.access_token,
      refresh_token: pair.refresh_token,
    };
  }

  private static buildTokenPair(identity: TokenIdentity): BuiltTokenPair {
    const accessJti = crypto.randomUUID();
    const refreshJti = crypto.randomUUID();
    const commonOptions = {
      algorithm: 'HS256' as const,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    };

    const accessToken = jwt.sign(
      { ...identity, tokenType: 'access', jti: accessJti, sessionJti: refreshJti },
      env.JWT_SECRET,
      { ...commonOptions, expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
    );
    const refreshToken = jwt.sign(
      { ...identity, tokenType: 'refresh', jti: refreshJti, sessionJti: refreshJti },
      env.JWT_REFRESH_SECRET,
      { ...commonOptions, expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
    );
    const decodedRefresh = jwt.decode(refreshToken) as jwt.JwtPayload;

    if (!decodedRefresh.exp) {
      throw new Error('Refresh token expiration could not be determined.');
    }

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      refreshJti,
      refreshHash: this.hashToken(refreshToken),
      refreshExpiresAt: new Date(decodedRefresh.exp * 1000),
    };
  }

  private static verifyRefreshToken(rawRefreshToken: string): JwtPayload {
    try {
      const decoded = jwt.verify(rawRefreshToken, env.JWT_REFRESH_SECRET, {
        algorithms: ['HS256'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      }) as JwtPayload;

      if (decoded.tokenType !== 'refresh' || !decoded.jti) {
        throw new Error('Expected a refresh token.');
      }
      return decoded;
    } catch {
      throw new Error('Refresh token is invalid or expired.');
    }
  }

  private static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private static describeDevice(userAgent?: string | null): string | undefined {
    if (!userAgent) return undefined;
    const browser = /edg\//i.test(userAgent) ? 'Edge'
      : /chrome|crios/i.test(userAgent) ? 'Chrome'
        : /firefox|fxios/i.test(userAgent) ? 'Firefox'
          : /safari/i.test(userAgent) ? 'Safari'
            : 'Web browser';
    const platform = /iphone/i.test(userAgent) ? 'iPhone'
      : /ipad/i.test(userAgent) ? 'iPad'
        : /android/i.test(userAgent) ? 'Android'
          : /windows/i.test(userAgent) ? 'Windows'
            : /macintosh|mac os/i.test(userAgent) ? 'macOS'
              : /linux/i.test(userAgent) ? 'Linux'
                : undefined;
    return platform ? `${browser} on ${platform}` : browser;
  }
}
