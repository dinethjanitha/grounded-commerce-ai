import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import {
  ApiKeyContext,
  getDbClient,
  JwtPayload,
  withTenantContext,
} from '@ai-saas/shared';
import { env } from '../config/env.js';

// Extend Express Request to include user & tenantId
export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
  tenantId?: string;
  planTier?: string;
  requestsPerMinute?: number;
  apiKey?: ApiKeyContext;
}

/**
 * Middleware to verify JWT token and inject tenant context.
 */
export async function authenticateJwt(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized. Missing or malformed Bearer token.' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }) as JwtPayload;

    if (decoded.tokenType !== 'access' || !decoded.sessionJti) {
      throw new Error('Expected an access token.');
    }
    if (env.REQUIRE_EMAIL_VERIFICATION && !decoded.emailVerified) {
      res.status(403).json({ error: 'Email verification is required.' });
      return;
    }

    const sql = getDbClient();
    const rows = await sql`SELECT * FROM get_access_context(${decoded.userId}, ${decoded.tenantId})`;
    const context = rows[0];
    const [session] = await withTenantContext(decoded.tenantId, (tenantSql) => tenantSql`
      SELECT 1 FROM refresh_tokens
      WHERE tenant_id = ${decoded.tenantId} AND user_id = ${decoded.userId}
        AND jti = ${decoded.sessionJti} AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
    `);
    if (!context || !context.user_is_active || context.tenant_status !== 'active') {
      res.status(403).json({ error: 'Access is blocked because the account or company is inactive.' });
      return;
    }
    if (!session) {
      res.status(401).json({ error: 'The session has been revoked or expired.' });
      return;
    }
    if (
      Number(context.user_auth_version) !== decoded.userAuthVersion ||
      Number(context.tenant_auth_version) !== decoded.tenantAuthVersion
    ) {
      res.status(401).json({ error: 'Authorization changed. Please sign in again.' });
      return;
    }

    decoded.role = context.role;
    decoded.planTier = context.plan_tier;
    req.user = decoded;
    req.tenantId = decoded.tenantId;
    req.planTier = context.plan_tier;
    req.requestsPerMinute = Number(context.requests_per_minute);
    next();
  } catch (err) {
    res.status(401).json({ error: 'Unauthorized. Token is invalid or expired.' });
  }
}

export function requireRoles(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden. Insufficient role permissions.' });
      return;
    }
    next();
  };
}

export async function authenticateApiKey(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const rawApiKey = req.header('X-Tenant-Key');
  if (!rawApiKey || !/^tpk_live_[a-f0-9]{8}_[a-f0-9]{64}$/.test(rawApiKey)) {
    res.status(401).json({ error: 'Unauthorized. Missing or malformed tenant API key.' });
    return;
  }

  const keyHash = crypto.createHash('sha256').update(rawApiKey).digest('hex');

  try {
    const sql = getDbClient();
    const rows = await sql`SELECT * FROM get_api_key_context(${keyHash})`;
    const key = rows[0];
    const expired = key?.expires_at && new Date(key.expires_at).getTime() <= Date.now();

    if (!key || key.tenant_status !== 'active' || !key.is_active || key.revoked_at || expired) {
      res.status(401).json({ error: 'Unauthorized. API key is invalid, expired, or revoked.' });
      return;
    }

    const context: ApiKeyContext = {
      apiKeyId: key.api_key_id,
      tenantId: key.tenant_id,
      keyPrefix: key.key_prefix,
      keyName: key.key_name,
      permissions: Array.isArray(key.permissions) ? key.permissions : [],
      planTier: key.plan_tier,
      requestsPerMinute: Number(key.requests_per_minute),
    };

    req.apiKey = context;
    req.tenantId = context.tenantId;
    req.planTier = context.planTier;
    req.requestsPerMinute = context.requestsPerMinute;

    await withTenantContext(context.tenantId, async (tenantSql) => {
      await tenantSql`
        UPDATE api_keys
        SET last_used_at = CURRENT_TIMESTAMP
        WHERE id = ${context.apiKeyId}
      `;
    });

    next();
  } catch (error) {
    console.error('API key authentication error:', (error as Error).message);
    res.status(503).json({ error: 'API key authentication is temporarily unavailable.' });
  }
}

export function requireApiKeyPermissions(...requiredPermissions: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const permissions = req.apiKey?.permissions || [];
    if (!requiredPermissions.every((permission) => permissions.includes(permission))) {
      res.status(403).json({ error: 'Forbidden. API key lacks required permissions.' });
      return;
    }
    next();
  };
}
