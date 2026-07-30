import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { getDbClient, PlatformJwtPayload } from '@ai-saas/shared';
import { env } from '../config/env.js';

export interface PlatformRequest extends Request {
  platformAdmin?: PlatformJwtPayload;
}

export async function authenticatePlatformAdmin(req: PlatformRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.header('Authorization');
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized. Missing platform Bearer token.' });
    return;
  }
  try {
    const decoded = jwt.verify(header.slice(7), env.PLATFORM_JWT_SECRET || env.JWT_SECRET, {
      algorithms: ['HS256'], issuer: env.PLATFORM_JWT_ISSUER, audience: env.PLATFORM_JWT_AUDIENCE,
    }) as PlatformJwtPayload;
    if (decoded.tokenType !== 'platform_access') throw new Error('Wrong token type.');
    if (!decoded.sessionJti) throw new Error('Platform session binding is missing.');
    const sql = getDbClient();
    const rows = await sql`
      SELECT a.id, a.email, a.role, a.is_active, a.auth_version,
        EXISTS (
          SELECT 1 FROM platform_refresh_tokens r
          WHERE r.platform_admin_id = a.id AND r.jti = ${decoded.sessionJti}
            AND r.revoked_at IS NULL AND r.expires_at > CURRENT_TIMESTAMP
        ) AS session_active
      FROM platform_admins a WHERE a.id = ${decoded.platformAdminId}
    `;
    const admin = rows[0];
    if (!admin || !admin.is_active || !admin.session_active || Number(admin.auth_version) !== decoded.authVersion) throw new Error('Inactive administrator or session.');
    decoded.role = admin.role;
    req.platformAdmin = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized. Platform token is invalid or expired.' });
  }
}

export function requirePlatformRole(...roles: string[]) {
  return (req: PlatformRequest, res: Response, next: NextFunction): void => {
    if (!req.platformAdmin || !roles.includes(req.platformAdmin.role)) {
      res.status(403).json({ error: 'Forbidden. Insufficient platform permissions.' });
      return;
    }
    next();
  };
}
