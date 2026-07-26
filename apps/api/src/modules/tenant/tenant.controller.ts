import { Request, Response, Router } from 'express';
import {
  acceptInvitationSchema, createInvitationSchema, invitationIdSchema, memberIdSchema,
  paginationSchema, tenantUpdateSchema, updateMemberSchema,
} from '@ai-saas/shared';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../../middleware/auth.middleware.js';
import { publicAuthRateLimiter, tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { TenantService } from './tenant.service.js';

export const tenantRouter = Router();

function auditContext(req: AuthenticatedRequest) {
  return {
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    ipAddress: req.ip,
    requestId: String(req.header('X-Request-ID') || ''),
  };
}

function sendError(res: Response, error: unknown, fallback: string) {
  const validation = error && typeof error === 'object' && (error as { name?: string }).name === 'ZodError';
  res.status(validation ? 400 : 400).json({ error: validation ? 'Validation Error' : ((error as Error).message || fallback) });
}

tenantRouter.post('/invitations/accept', publicAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.status(201).json({ user: await TenantService.acceptInvitation(acceptInvitationSchema.parse(req.body)) }); }
  catch (error) { sendError(res, error, 'Invitation acceptance failed.'); }
});

tenantRouter.use(authenticateJwt, tenantRateLimiter);

tenantRouter.get('/', async (req: AuthenticatedRequest, res: Response) => {
  res.json({ tenant: await TenantService.getTenant(req.tenantId!) });
});

tenantRouter.patch('/', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ tenant: await TenantService.updateTenant(req.tenantId!, tenantUpdateSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Company update failed.'); }
});

tenantRouter.get('/entitlements', async (req: AuthenticatedRequest, res: Response) => {
  res.json({ entitlements: await TenantService.getEntitlements(req.tenantId!) });
});

tenantRouter.get('/members', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await TenantService.listMembers(req.tenantId!, paginationSchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Member listing failed.'); }
});

tenantRouter.patch('/members/:memberId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ member: await TenantService.updateMember(req.tenantId!, memberIdSchema.parse(req.params.memberId), updateMemberSchema.parse(req.body), auditContext(req)) });
  } catch (error) { sendError(res, error, 'Member update failed.'); }
});

tenantRouter.post('/members/:memberId/transfer-ownership', requireRoles('owner'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ ownership: await TenantService.transferOwnership(req.tenantId!, memberIdSchema.parse(req.params.memberId), auditContext(req)) });
  } catch (error) { sendError(res, error, 'Ownership transfer failed.'); }
});

tenantRouter.delete('/members/:memberId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    await TenantService.updateMember(req.tenantId!, memberIdSchema.parse(req.params.memberId), { is_active: false }, auditContext(req));
    res.status(204).send();
  } catch (error) { sendError(res, error, 'Member deactivation failed.'); }
});

tenantRouter.get('/invitations', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  res.json({ invitations: await TenantService.listInvitations(req.tenantId!) });
});

tenantRouter.post('/invitations', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.status(201).json({ invitation: await TenantService.createInvitation(req.tenantId!, createInvitationSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Invitation creation failed.'); }
});

tenantRouter.post('/invitations/:invitationId/resend', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ invitation: await TenantService.resendInvitation(req.tenantId!, invitationIdSchema.parse(req.params.invitationId), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Invitation resend failed.'); }
});

tenantRouter.delete('/invitations/:invitationId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    await TenantService.revokeInvitation(req.tenantId!, invitationIdSchema.parse(req.params.invitationId), auditContext(req));
    res.status(204).send();
  } catch (error) { sendError(res, error, 'Invitation revocation failed.'); }
});
