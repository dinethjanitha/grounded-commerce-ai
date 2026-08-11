import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../../middleware/auth.middleware.js';
import { publicWidgetConfigRateLimiter, publicWidgetSessionRateLimiter, tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { normalizeWidgetOrigin, WidgetService } from './widget.service.js';

const unavailable = { error: 'Widget is unavailable.' };
const installationInput = z.object({ label: z.string().trim().min(1).max(120), allowed_origins: z.array(z.string().min(1).max(300)).min(1).max(50), public_config: z.object({ assistant_name: z.string().max(80).optional(), default_locale: z.string().max(10).optional(), supported_locales: z.array(z.string().max(10)).max(10).optional(), theme: z.object({ primary: z.string().optional(), foreground: z.string().optional(), background: z.string().optional() }).strict().optional() }).strict().optional() }).strict();
const updateInput = installationInput.partial().extend({ enabled: z.boolean().optional() }).strict();
const sessionInput = z.object({ widget_key: z.string().max(80), bootstrap_id: z.string().uuid() }).strict();

function cors(req: Request, res: Response) {
  const raw = req.header('Origin');
  if (!raw) throw new Error('Widget is unavailable.');
  const origin = normalizeWidgetOrigin(raw);
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Vary', 'Origin');
  return origin;
}
function fail(res: Response, error: unknown) { const status = (error as { name?: string }).name === 'ZodError' ? 400 : 404; res.status(status).json(unavailable); }

export const publicWidgetRouter = Router();
publicWidgetRouter.options(['/config', '/session'], (req, res) => { try { cors(req, res); res.setHeader('Access-Control-Allow-Methods', req.path === '/session' ? 'POST, OPTIONS' : 'GET, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.setHeader('Access-Control-Max-Age', '600'); res.status(204).end(); } catch (e) { fail(res, e); } });
publicWidgetRouter.get('/config', publicWidgetConfigRateLimiter, async (req, res) => { try { const origin = cors(req, res); res.json(await WidgetService.publicConfig(String(req.query.key || ''), origin)); } catch (e) { fail(res, e); } });
publicWidgetRouter.post('/session', publicWidgetSessionRateLimiter, async (req, res) => { try { const origin = cors(req, res); const body = sessionInput.parse(req.body); const cookie = req.header('Cookie')?.match(/(?:^|;\s*)wws=([^;]+)/)?.[1]; const bearer = req.header('Authorization')?.match(/^WidgetSession (wst_[A-Za-z0-9_-]+)$/)?.[1]; const result = await WidgetService.bootstrap(body.widget_key, origin, body.bootstrap_id, bearer || cookie); res.setHeader('Set-Cookie', `wws=${result.session_token}; Path=/api/v1/public/widget; Max-Age=86400; Secure; HttpOnly; SameSite=None; Partitioned`); res.status(201).json(result); } catch (e) { fail(res, e); } });

export const widgetManagementRouter = Router();
widgetManagementRouter.use(authenticateJwt, tenantRateLimiter);
const context = (req: AuthenticatedRequest) => ({ actorId: req.user!.userId, actorRole: req.user!.role, ipAddress: req.ip, requestId: String(req.header('X-Request-ID') || '') });
widgetManagementRouter.get('/', async (req: AuthenticatedRequest, res) => res.json({ installations: await WidgetService.list(req.tenantId!) }));
widgetManagementRouter.post('/', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.status(201).json(await WidgetService.create(req.tenantId!, installationInput.parse(req.body), context(req))); } catch (e) { fail(res, e); } });
widgetManagementRouter.patch('/:id', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.json({ installation: await WidgetService.update(req.tenantId!, z.string().uuid().parse(req.params.id), updateInput.parse(req.body), context(req)) }); } catch (e) { fail(res, e); } });
widgetManagementRouter.post('/:id/rotate', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.json(await WidgetService.rotate(req.tenantId!, z.string().uuid().parse(req.params.id), context(req))); } catch (e) { fail(res, e); } });
widgetManagementRouter.delete('/:id', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.json(await WidgetService.revoke(req.tenantId!, z.string().uuid().parse(req.params.id), context(req))); } catch (e) { fail(res, e); } });
