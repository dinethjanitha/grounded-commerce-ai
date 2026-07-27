import { Request, Response, Router } from 'express';
import {
  apiKeyIdSchema,
  createApiKeySchema,
  googleAuthSchema,
  loginSchema,
  refreshTokenSchema,
  registerTenantSchema,
} from '@ai-saas/shared';
import { AuthService } from './auth.service.js';
import { AccountSecurityService } from '../account/account-security.service.js';
import {
  authenticateApiKey,
  authenticateJwt,
  AuthenticatedRequest,
  requireApiKeyPermissions,
  requireRoles,
} from '../../middleware/auth.middleware.js';
import {
  publicAuthRateLimiter,
  tenantRateLimiter,
} from '../../middleware/rate-limiter.middleware.js';

export const authRouter = Router();

function context(req: Request) {
  return { ipAddress: req.ip, userAgent: req.header('User-Agent'), requestId: req.header('X-Request-ID') };
}

function isValidationError(error: unknown): error is { name: string; errors: unknown } {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'ZodError');
}

authRouter.post('/register', publicAuthRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await AuthService.registerTenant(registerTenantSchema.parse(req.body), context(req));
    const verification = await AccountSecurityService.requestEmailVerification(result.tenant.id, result.user.id, result.user.email);
    res.status(201).json({ ...result, email_verification: verification });
  } catch (error) {
    if (isValidationError(error)) {
      res.status(400).json({ error: 'Validation Error', details: error.errors });
      return;
    }
    res.status(400).json({ error: (error as Error).message || 'Registration failed.' });
  }
});

authRouter.post('/login', publicAuthRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await AuthService.loginUser(loginSchema.parse(req.body), {
      ipAddress: req.ip, userAgent: req.header('User-Agent'), requestId: req.header('X-Request-ID'),
    });
    res.status(200).json(result);
  } catch (error) {
    if (isValidationError(error)) {
      res.status(400).json({ error: 'Validation Error', details: error.errors });
      return;
    }
    res.status(401).json({ error: (error as Error).message || 'Authentication failed.' });
  }
});

authRouter.post('/google', publicAuthRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const dto = googleAuthSchema.parse(req.body);
    res.status(200).json(await AuthService.googleAuth(dto.id_token, context(req)));
  } catch (error) {
    if (isValidationError(error)) {
      res.status(400).json({ error: 'Validation Error', details: error.errors });
      return;
    }
    res.status(401).json({ error: (error as Error).message || 'Google Authentication failed.' });
  }
});

authRouter.post('/refresh', publicAuthRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const dto = refreshTokenSchema.parse(req.body);
    res.status(200).json(await AuthService.refreshTokens(dto.refresh_token, context(req)));
  } catch (error) {
    if (isValidationError(error)) {
      res.status(400).json({ error: 'Validation Error', details: error.errors });
      return;
    }
    res.status(401).json({ error: (error as Error).message || 'Refresh failed.' });
  }
});

authRouter.post('/logout', publicAuthRateLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const dto = refreshTokenSchema.parse(req.body);
    await AuthService.logout(dto.refresh_token);
    res.status(204).send();
  } catch (error) {
    if (isValidationError(error)) {
      res.status(400).json({ error: 'Validation Error', details: error.errors });
      return;
    }
    res.status(401).json({ error: (error as Error).message || 'Logout failed.' });
  }
});

authRouter.post(
  '/logout-all',
  authenticateJwt,
  tenantRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await AuthService.logoutAll(req.tenantId!, req.user!.userId);
    res.status(204).send();
  }
);

authRouter.post(
  '/api-keys',
  authenticateJwt,
  requireRoles('owner', 'admin'),
  tenantRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const dto = createApiKeySchema.parse(req.body);
      res.status(201).json(await AuthService.createApiKey(req.tenantId!, dto));
    } catch (error) {
      if (isValidationError(error)) {
        res.status(400).json({ error: 'Validation Error', details: error.errors });
        return;
      }
      res.status(400).json({ error: 'API key creation failed.' });
    }
  }
);

authRouter.get(
  '/api-keys',
  authenticateJwt,
  requireRoles('owner', 'admin'),
  tenantRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    res.status(200).json({ api_keys: await AuthService.listApiKeys(req.tenantId!) });
  }
);

authRouter.delete(
  '/api-keys/:apiKeyId',
  authenticateJwt,
  requireRoles('owner', 'admin'),
  tenantRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const apiKeyId = apiKeyIdSchema.parse(req.params.apiKeyId);
      const revoked = await AuthService.revokeApiKey(req.tenantId!, apiKeyId);
      if (!revoked) {
        res.status(404).json({ error: 'API key was not found or is already revoked.' });
        return;
      }
      res.status(204).send();
    } catch (error) {
      if (isValidationError(error)) {
        res.status(400).json({ error: 'Validation Error', details: error.errors });
        return;
      }
      res.status(400).json({ error: 'API key revocation failed.' });
    }
  }
);

authRouter.get(
  '/api-key-context',
  authenticateApiKey,
  requireApiKeyPermissions('config:read'),
  tenantRateLimiter,
  (req: AuthenticatedRequest, res: Response): void => {
    res.status(200).json({
      tenant_id: req.tenantId,
      plan_tier: req.planTier,
      api_key: {
        id: req.apiKey!.apiKeyId,
        prefix: req.apiKey!.keyPrefix,
        name: req.apiKey!.keyName,
        permissions: req.apiKey!.permissions,
      },
    });
  }
);
