import { Request, Response, Router } from 'express';
import {
  acceptPlatformAdminInvitationSchema, completePlatformAdminMfaResetSchema,
  createPlatformAdminInvitationSchema, paginationSchema, platformAdminIdSchema, platformAuditQuerySchema,
  platformAdminInvitationIdSchema, platformAdminReasonSchema, platformLoginSchema,
  platformMfaSchema, platformTenantPlanSchema, platformTenantStatusSchema,
  refreshTokenSchema, tenantIdSchema, tokenVerificationSchema, updatePlatformAdminSchema,
} from '@ai-saas/shared';
import { authenticatePlatformAdmin, PlatformRequest, requirePlatformRole } from '../../middleware/platform-auth.middleware.js';
import { platformAuthRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { PlatformService } from './platform.service.js';

export const platformRouter = Router();
function fail(res: Response, error: unknown, status = 400) { res.status(status).json({ error: (error as Error).message || 'Platform operation failed.' }); }
function context(req: PlatformRequest) { return { adminId: req.platformAdmin!.platformAdminId, ipAddress: req.ip, requestId: String(req.header('X-Request-ID') || '') }; }
function publicContext(req: Request) { return { ipAddress: req.ip, requestId: String(req.header('X-Request-ID') || '') }; }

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
platformRouter.get('/auth/invitations', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.json({ invitation: await PlatformService.getAdministratorInvitation(tokenVerificationSchema.parse(req.query).token) }); } catch (error) { fail(res, error, 400); }
});
platformRouter.post('/auth/invitations/accept', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.status(201).json({ admin: await PlatformService.acceptAdministratorInvitation(acceptPlatformAdminInvitationSchema.parse(req.body), publicContext(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.get('/auth/mfa-reset', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.json({ recovery: await PlatformService.getAdministratorMfaReset(tokenVerificationSchema.parse(req.query).token) }); } catch (error) { fail(res, error, 400); }
});
platformRouter.post('/auth/mfa-reset', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.json({ admin: await PlatformService.completeAdministratorMfaReset(completePlatformAdminMfaResetSchema.parse(req.body), publicContext(req)) }); } catch (error) { fail(res, error); }
});

platformRouter.use(authenticatePlatformAdmin);
platformRouter.get('/tenants', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => {
  try { res.json(await PlatformService.listTenants(req.platformAdmin!.platformAdminId, paginationSchema.parse(req.query))); } catch (error) { fail(res, error); }
});
platformRouter.get('/tenants/:tenantId', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ tenant: await PlatformService.getTenant(req.platformAdmin!.platformAdminId, tenantIdSchema.parse(req.params.tenantId)) }); } catch (error) { fail(res, error, 404); }
});
platformRouter.post('/tenants/:tenantId/status', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ tenant: await PlatformService.setTenantStatus(tenantIdSchema.parse(req.params.tenantId), platformTenantStatusSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.post('/tenants/:tenantId/plan', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ tenant: await PlatformService.setTenantPlan(tenantIdSchema.parse(req.params.tenantId), platformTenantPlanSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.get('/audit-logs', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => {
  try {
    const query = platformAuditQuerySchema.parse(req.query);
    if (req.platformAdmin!.role === 'support' && !query.tenant_id) return fail(res, new Error('Support access requires a tenant filter.'), 403);
    res.json(await PlatformService.listAuditLogs(req.platformAdmin!.platformAdminId, query));
  } catch (error) { fail(res, error); }
});

platformRouter.get('/administrators', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.json(await PlatformService.listAdministrators(req.platformAdmin!.platformAdminId, paginationSchema.parse(req.query))); } catch (error) { fail(res, error); }
});
platformRouter.post('/administrators/invitations', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.status(201).json({ invitation: await PlatformService.createAdministratorInvitation(createPlatformAdminInvitationSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.post('/administrators/invitations/:invitationId/resend', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ invitation: await PlatformService.resendAdministratorInvitation(platformAdminInvitationIdSchema.parse(req.params.invitationId), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.post('/administrators/invitations/:invitationId/revoke', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ invitation: await PlatformService.revokeAdministratorInvitation(platformAdminInvitationIdSchema.parse(req.params.invitationId), platformAdminReasonSchema.parse(req.body).reason, context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.patch('/administrators/:adminId', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ admin: await PlatformService.updateAdministrator(platformAdminIdSchema.parse(req.params.adminId), updatePlatformAdminSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
});
platformRouter.post('/administrators/:adminId/mfa-reset', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.json(await PlatformService.requestAdministratorMfaReset(platformAdminIdSchema.parse(req.params.adminId), platformAdminReasonSchema.parse(req.body).reason, context(req))); } catch (error) { fail(res, error); }
});
