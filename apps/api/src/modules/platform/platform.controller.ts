import { Request, Response, Router } from 'express';
import {
  paginationSchema, platformLoginSchema, platformMfaSchema, platformTenantPlanSchema,
  platformTenantStatusSchema, refreshTokenSchema, tenantIdSchema,
} from '@ai-saas/shared';
import { authenticatePlatformAdmin, PlatformRequest, requirePlatformRole } from '../../middleware/platform-auth.middleware.js';
import { platformAuthRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { PlatformService } from './platform.service.js';

export const platformRouter = Router();
function fail(res: Response, error: unknown, status = 400) { res.status(status).json({ error: (error as Error).message || 'Platform operation failed.' }); }
function context(req: PlatformRequest) { return { adminId: req.platformAdmin!.platformAdminId, ipAddress: req.ip, requestId: String(req.header('X-Request-ID') || '') }; }

platformRouter.post('/auth/login', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.json(await PlatformService.login(platformLoginSchema.parse(req.body))); } catch (error) { fail(res, error, 401); }
});
platformRouter.post('/auth/verify-mfa', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { const dto = platformMfaSchema.parse(req.body); res.json(await PlatformService.verifyMfa(dto.challenge_token, dto.code)); } catch (error) { fail(res, error, 401); }
});
platformRouter.post('/auth/refresh', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { const dto = refreshTokenSchema.parse(req.body); res.json(await PlatformService.refresh(dto.refresh_token)); } catch (error) { fail(res, error, 401); }
});
platformRouter.post('/auth/logout', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { const dto = refreshTokenSchema.parse(req.body); await PlatformService.logout(dto.refresh_token); res.status(204).send(); } catch (error) { fail(res, error, 401); }
});

platformRouter.use(authenticatePlatformAdmin, requirePlatformRole('superadmin'));
platformRouter.get('/tenants', async (req: PlatformRequest, res: Response) => {
  try { res.json(await PlatformService.listTenants(req.platformAdmin!.platformAdminId, paginationSchema.parse(req.query))); } catch (error) { fail(res, error); }
});
platformRouter.get('/tenants/:tenantId', async (req: PlatformRequest, res: Response) => {
  try { res.json({ tenant: await PlatformService.getTenant(req.platformAdmin!.platformAdminId, tenantIdSchema.parse(req.params.tenantId)) }); } catch (error) { fail(res, error, 404); }
});
platformRouter.post('/tenants/:tenantId/status', async (req: PlatformRequest, res: Response) => {
  try { res.json({ tenant: await PlatformService.setTenantStatus(tenantIdSchema.parse(req.params.tenantId), platformTenantStatusSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.post('/tenants/:tenantId/plan', async (req: PlatformRequest, res: Response) => {
  try { res.json({ tenant: await PlatformService.setTenantPlan(tenantIdSchema.parse(req.params.tenantId), platformTenantPlanSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.get('/audit-logs', async (req: PlatformRequest, res: Response) => {
  try {
    const tenantId = req.query.tenant_id ? tenantIdSchema.parse(req.query.tenant_id) : null;
    res.json(await PlatformService.listAuditLogs(req.platformAdmin!.platformAdminId, tenantId, paginationSchema.parse(req.query)));
  } catch (error) { fail(res, error); }
});
