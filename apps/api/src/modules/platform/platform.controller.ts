import { Request, Response, Router } from 'express';
import {
  acceptPlatformAdminInvitationSchema, completePlatformAdminMfaResetSchema,
  createPlatformAdminInvitationSchema, paginationSchema, platformAdminIdSchema, platformAuditQuerySchema,
  platformAdminInvitationIdSchema, platformAdminReasonSchema, platformChangePasswordSchema,
  platformForgotPasswordSchema, platformLoginSchema, platformResetPasswordSchema, platformSessionIdSchema,
  platformMfaSchema, platformTenantPlanSchema, platformTenantStatusSchema,
  refreshTokenSchema, tenantIdSchema, tokenVerificationSchema, updatePlatformAdminSchema,
} from '@ai-saas/shared';
import { authenticatePlatformAdmin, PlatformRequest, requirePlatformRole } from '../../middleware/platform-auth.middleware.js';
import { platformAuthRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { PlatformService } from './platform.service.js';
import { z } from 'zod';

export const platformRouter = Router();
function fail(res: Response, error: unknown, status = 400) { res.status(status).json({ error: (error as Error).message || 'Platform operation failed.' }); }
function context(req: PlatformRequest) { return { adminId: req.platformAdmin!.platformAdminId, ipAddress: req.ip, userAgent: req.header('User-Agent'), requestId: String(req.header('X-Request-ID') || '') }; }
function publicContext(req: Request) { return { ipAddress: req.ip, userAgent: req.header('User-Agent'), requestId: String(req.header('X-Request-ID') || '') }; }

platformRouter.post('/auth/login', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.json(await PlatformService.login(platformLoginSchema.parse(req.body), publicContext(req))); } catch (error) { fail(res, error, 401); }
});
platformRouter.post('/auth/verify-mfa', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { const dto = platformMfaSchema.parse(req.body); res.json(await PlatformService.verifyMfa(dto.challenge_token, dto.code, publicContext(req))); } catch (error) { fail(res, error, 401); }
});
platformRouter.post('/auth/refresh', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { const dto = refreshTokenSchema.parse(req.body); res.json(await PlatformService.refresh(dto.refresh_token, publicContext(req))); } catch (error) { fail(res, error, 401); }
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
platformRouter.post('/auth/forgot-password', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.status(202).json(await PlatformService.forgotPassword(platformForgotPasswordSchema.parse(req.body).email, publicContext(req))); } catch (error) { fail(res, error); }
});
platformRouter.post('/auth/reset-password', platformAuthRateLimiter, async (req: Request, res: Response) => {
  try { const dto = platformResetPasswordSchema.parse(req.body); await PlatformService.resetPassword(dto.token, dto.password, publicContext(req)); res.status(204).send(); } catch (error) { fail(res, error); }
});

platformRouter.use(authenticatePlatformAdmin);
platformRouter.get('/security/profile', async (req: PlatformRequest, res: Response) => {
  try { res.json(await PlatformService.getSecurityProfile(req.platformAdmin!.platformAdminId)); } catch (error) { fail(res, error, 404); }
});
platformRouter.post('/security/change-password', async (req: PlatformRequest, res: Response) => {
  try { const dto = platformChangePasswordSchema.parse(req.body); await PlatformService.changePassword(req.platformAdmin!.platformAdminId, dto.current_password, dto.new_password, publicContext(req)); res.status(204).send(); } catch (error) { fail(res, error); }
});
platformRouter.get('/security/sessions', async (req: PlatformRequest, res: Response) => {
  try { res.json({ sessions: await PlatformService.listSessions(req.platformAdmin!.platformAdminId) }); } catch (error) { fail(res, error); }
});
platformRouter.delete('/security/sessions/:sessionId', async (req: PlatformRequest, res: Response) => {
  try { res.json({ session: await PlatformService.revokeSession(req.platformAdmin!.platformAdminId, platformSessionIdSchema.parse(req.params.sessionId), publicContext(req)) }); } catch (error) { fail(res, error, 404); }
});
platformRouter.post('/security/logout-all', async (req: PlatformRequest, res: Response) => {
  try { await PlatformService.logoutAllSessions(req.platformAdmin!.platformAdminId, publicContext(req)); res.status(204).send(); } catch (error) { fail(res, error); }
});
platformRouter.get('/security/events', async (req: PlatformRequest, res: Response) => {
  try { res.json({ events: await PlatformService.listSecurityEvents(req.platformAdmin!.platformAdminId) }); } catch (error) { fail(res, error); }
});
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
platformRouter.get('/tenants/:tenantId/trial', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => { try { res.json({ subscription: await PlatformService.getTenantSubscription(req.platformAdmin!.platformAdminId, tenantIdSchema.parse(req.params.tenantId)) }); } catch (error) { fail(res, error); } });
platformRouter.post('/tenants/:tenantId/trial', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => { try { res.status(201).json({ subscription: await PlatformService.grantTenantTrial(tenantIdSchema.parse(req.params.tenantId), trialSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); } });
platformRouter.post('/tenants/:tenantId/trial/extend', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => { try { const dto=trialActionSchema.parse(req.body); res.json({ subscription: await PlatformService.extendTenantTrial(tenantIdSchema.parse(req.params.tenantId), dto.days || 7, dto.reason, context(req)) }); } catch (error) { fail(res, error); } });
platformRouter.post('/tenants/:tenantId/trial/end', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => { try { res.json({ subscription: await PlatformService.endTenantTrial(tenantIdSchema.parse(req.params.tenantId), trialActionSchema.parse(req.body).reason, context(req)) }); } catch (error) { fail(res, error); } });
platformRouter.post('/tenants/:tenantId/trial/convert', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => { try { res.json({ subscription: await PlatformService.convertTenantTrial(tenantIdSchema.parse(req.params.tenantId), trialActionSchema.parse(req.body).reason, context(req)) }); } catch (error) { fail(res, error); } });
platformRouter.get('/audit-logs', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => {
  try {
    const query = platformAuditQuerySchema.parse(req.query);
    if (req.platformAdmin!.role === 'support' && !query.tenant_id) return fail(res, new Error('Support access requires a tenant filter.'), 403);
    res.json(await PlatformService.listAuditLogs(req.platformAdmin!.platformAdminId, query));
  } catch (error) { fail(res, error); }
});
const platformUsageQuerySchema = z.object({
  from: z.coerce.date().optional(), to: z.coerce.date().optional(), tenant_id: z.string().uuid().optional(),
}).strict();
platformRouter.get('/usage/summary', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => {
  try {
    const query = platformUsageQuerySchema.parse(req.query);
    const to = query.to || new Date(Date.now() + 24 * 60 * 60 * 1000);
    const from = query.from || new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (from >= to || to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000) return fail(res, new Error('Usage date range is invalid.'));
    res.json(await PlatformService.usageBreakdown(req.platformAdmin!.platformAdminId, from, to, query.tenant_id));
  } catch (error) { fail(res, error); }
});
const planCatalogSchema = z.object({ plan_tier: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_-]{1,49}$/, 'Use a lowercase plan key such as pro_plus (letters, numbers, _ or -).'), display_name: z.string().trim().min(2).max(120), description: z.string().max(2000).default(''), status: z.enum(['active','private','archived']).default('active'), trial_days: z.number().int().min(0).max(365).default(0), display_order: z.number().int().min(0).max(10000).default(0), currency: z.string().regex(/^[A-Z]{3}$/), monthly_price: z.number().finite().min(0), annual_price: z.number().finite().min(0), max_users: z.number().int().min(1).max(100000), max_api_keys: z.number().int().min(1).max(100000), max_documents: z.number().int().min(1).max(1000000), storage_bytes: z.number().int().min(1), requests_per_minute: z.number().int().min(1).max(100000), monthly_messages: z.number().int().min(1).max(100000000), features: z.record(z.boolean()).default({}), reason: z.string().trim().min(3).max(1000) }).strict();
const trialSchema = z.object({ plan_tier: z.string().trim().min(2).max(50), days: z.number().int().min(1).max(365), reason: z.string().trim().min(3).max(1000) }).strict();
const trialActionSchema = z.object({ days: z.number().int().min(1).max(365).optional(), reason: z.string().trim().min(3).max(1000) }).strict();
platformRouter.get('/overview', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => {
  try { res.json(await PlatformService.overview(req.platformAdmin!.platformAdminId)); } catch (error) { fail(res, error); }
});
platformRouter.get('/failures', requirePlatformRole('superadmin', 'admin'), async (req: PlatformRequest, res: Response) => { try { res.json({ failures: await PlatformService.failedRequests(req.platformAdmin!.platformAdminId) }); } catch (error) { fail(res, error); } });
platformRouter.get('/plans', requirePlatformRole('superadmin', 'admin', 'support'), async (req: PlatformRequest, res: Response) => {
  try { res.json({ plans: await PlatformService.listPlans(req.platformAdmin!.platformAdminId) }); } catch (error) { fail(res, error); }
});
platformRouter.post('/plans', requirePlatformRole('superadmin'), async (req: PlatformRequest, res: Response) => {
  try { res.status(201).json({ plan: await PlatformService.createPlan(planCatalogSchema.parse(req.body), context(req)) }); } catch (error) { fail(res, error); }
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
