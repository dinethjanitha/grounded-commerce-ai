import { Request, Response, Router } from 'express';
import {
  changePasswordSchema, forgotPasswordSchema, mfaConfirmSchema, mfaDisableSchema,
  mfaLoginSchema, resetPasswordSchema, sessionIdSchema, tokenVerificationSchema,
} from '@ai-saas/shared';
import { authenticateJwt, AuthenticatedRequest } from '../../middleware/auth.middleware.js';
import { publicAuthRateLimiter, tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { AuthService } from '../auth/auth.service.js';
import { AccountSecurityService } from './account-security.service.js';

export const accountRouter = Router();
function context(req: Request) { return { ipAddress: req.ip, userAgent: req.header('User-Agent'), requestId: req.header('X-Request-ID') }; }
function fail(res: Response, error: unknown, status = 400) { res.status(status).json({ error: (error as Error).message || 'Account security operation failed.' }); }

accountRouter.post('/verify-email', publicAuthRateLimiter, async (req, res) => {
  try { await AccountSecurityService.verifyEmail(tokenVerificationSchema.parse(req.body).token); res.status(204).send(); } catch (error) { fail(res, error); }
});
accountRouter.post('/forgot-password', publicAuthRateLimiter, async (req, res) => {
  try { res.status(202).json(await AccountSecurityService.forgotPassword(forgotPasswordSchema.parse(req.body).email)); } catch (error) { fail(res, error); }
});
accountRouter.post('/resend-verification', publicAuthRateLimiter, async (req, res) => {
  try { res.status(202).json(await AccountSecurityService.resendEmailVerification(forgotPasswordSchema.parse(req.body).email)); } catch (error) { fail(res, error); }
});
accountRouter.post('/reset-password', publicAuthRateLimiter, async (req, res) => {
  try { const dto = resetPasswordSchema.parse(req.body); await AccountSecurityService.resetPassword(dto.token, dto.password); res.status(204).send(); } catch (error) { fail(res, error); }
});
accountRouter.post('/mfa/verify-login', publicAuthRateLimiter, async (req, res) => {
  try { const dto = mfaLoginSchema.parse(req.body); res.json(await AuthService.verifyUserMfa(dto.challenge_token, dto.code, context(req))); } catch (error) { fail(res, error, 401); }
});

accountRouter.use(authenticateJwt, tenantRateLimiter);
accountRouter.post('/change-password', async (req: AuthenticatedRequest, res: Response) => {
  try { const dto = changePasswordSchema.parse(req.body); await AccountSecurityService.changePassword(req.tenantId!, req.user!.userId, dto.current_password, dto.new_password, context(req)); res.status(204).send(); } catch (error) { fail(res, error); }
});
accountRouter.get('/sessions', async (req: AuthenticatedRequest, res: Response) => {
  res.json({ sessions: await AccountSecurityService.listSessions(req.tenantId!, req.user!.userId) });
});
accountRouter.get('/security-profile', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await AccountSecurityService.getSecurityProfile(req.tenantId!, req.user!.userId)); } catch (error) { fail(res, error, 404); }
});
accountRouter.delete('/sessions/:sessionId', async (req: AuthenticatedRequest, res: Response) => {
  try { await AccountSecurityService.revokeSession(req.tenantId!, req.user!.userId, sessionIdSchema.parse(req.params.sessionId), context(req)); res.status(204).send(); } catch (error) { fail(res, error, 404); }
});
accountRouter.post('/mfa/setup', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await AccountSecurityService.setupMfa(req.tenantId!, req.user!.userId, req.user!.email)); } catch (error) { fail(res, error); }
});
accountRouter.post('/mfa/confirm', async (req: AuthenticatedRequest, res: Response) => {
  try { await AccountSecurityService.confirmMfa(req.tenantId!, req.user!.userId, mfaConfirmSchema.parse(req.body).code, context(req)); res.status(204).send(); } catch (error) { fail(res, error); }
});
accountRouter.delete('/mfa', async (req: AuthenticatedRequest, res: Response) => {
  try { const dto = mfaDisableSchema.parse(req.body); await AccountSecurityService.disableMfa(req.tenantId!, req.user!.userId, dto.password, dto.code, context(req)); res.status(204).send(); } catch (error) { fail(res, error); }
});
accountRouter.get('/security-events', async (req: AuthenticatedRequest, res: Response) => {
  res.json({ events: await AccountSecurityService.listEvents(req.tenantId!, req.user!.userId) });
});
