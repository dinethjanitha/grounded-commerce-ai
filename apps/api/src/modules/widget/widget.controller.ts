import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../../middleware/auth.middleware.js';
import { publicWidgetConfigRateLimiter, publicWidgetLeadRateLimiter, publicWidgetSessionRateLimiter, tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { normalizeWidgetOrigin, WidgetService } from './widget.service.js';
import { authenticateWidgetSession, WidgetSessionRequest } from '../../middleware/widget-session.middleware.js';
import { ConversationService } from '../conversations/conversation.service.js';
import { widgetConversationSchema, widgetHistoryQuerySchema, widgetSendSchema, widgetStartSchema } from '@ai-saas/shared';
import { WidgetLeadService } from './widget-lead.service.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';

const unavailable = { error: 'Widget is unavailable.' };
const leadConfigInput=z.object({enabled:z.boolean(),name:z.object({enabled:z.boolean(),required:z.boolean()}).strict(),email:z.object({enabled:z.boolean(),required:z.boolean()}).strict(),phone:z.object({enabled:z.boolean(),required:z.boolean()}).strict(),disclosure_text:z.string().trim().min(1).max(500),purpose_text:z.string().trim().min(1).max(300),privacy_policy_url:z.string().trim().max(500).nullable().optional()}).strict();
const installationInput = z.object({ label: z.string().trim().min(1).max(120), allowed_origins: z.array(z.string().min(1).max(300)).min(1).max(50), public_config: z.object({ assistant_name: z.string().max(80).optional(), default_locale: z.enum(['en','si','si-Latn','ta','ta-Latn']).optional(), supported_locales: z.array(z.enum(['en','si','si-Latn','ta','ta-Latn'])).max(5).optional(), theme: z.object({ primary: z.string().optional(), foreground: z.string().optional(), background: z.string().optional() }).strict().optional() }).strict().optional() }).strict();
const updateInput = installationInput.partial().extend({ enabled: z.boolean().optional(), lead_capture: leadConfigInput.optional() }).strict();
const sessionInput = z.object({ widget_key: z.string().max(80), bootstrap_id: z.string().uuid() }).strict();
const leadContact=z.object({name:z.string().max(120).optional(),email:z.string().max(254).optional(),phone:z.string().max(30).optional()}).strict();
const leadSubmit=z.object({operation_id:z.string().uuid(),conversation_id:z.string().uuid().optional(),consent:z.literal(true),fields:leadContact}).strict();
const leadAction=z.object({operation_id:z.string().uuid()}).strict();
const cancelInput=z.object({operation_id:z.string().uuid()}).strict();

function publicConversation(value:Record<string,unknown>){return widgetConversationSchema.parse({id:value.id,channel:value.channel,locale:value.locale,lifecycle_status:value.lifecycle_status,handling_mode:value.handling_mode,generation_status:value.generation_status,last_message_at:value.last_message_at,created_at:value.created_at,retention_expires_at:value.retention_expires_at});}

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
function conversationFail(req: WidgetSessionRequest, res: Response, error: unknown) {
  const value = error as { name?: string; message?: string; statusCode?: number; code?: string };
  const reasonCode = String(value.code || value.message || value.name || 'UNKNOWN')
    .toUpperCase().replace(/[^A-Z0-9:_-]+/g, '_').slice(0, 80);
  console.error(JSON.stringify({
    component: 'public_widget_conversation',
    event: 'message_processing_failed',
    request_id: req.header('X-Request-ID') || 'unknown',
    tenant_id: req.widgetSession?.tenantId || 'unknown',
    conversation_id: req.params.conversationId || 'unknown',
    reason_code: reasonCode || 'UNKNOWN',
  }));
  if (value.name === 'ZodError') { res.status(400).json({ error: 'Validation Error' }); return; }
  const status = typeof value.statusCode === 'number' && [402, 409, 429, 503].includes(value.statusCode) ? value.statusCode : 503;
  const message = status === 409 ? String(value.message || 'Conversation is busy. Retry safely.') : status === 429 ? 'Message limit reached. Try again later.' : 'Assistant is temporarily unavailable. Retry safely.';
  res.status(status).json({ error: message, code: value.code || undefined });
}
function managementFail(res: Response, error: unknown) {
  const value = error as { name?: string; message?: string; statusCode?: number };
  const validation = value.name === 'ZodError';
  const status = validation ? 400 : typeof value.statusCode === 'number' ? value.statusCode : 400;
  res.status(status).json({ error: validation ? 'Validation Error' : String(value.message || 'Widget management operation failed.').slice(0, 300) });
}

export const publicWidgetRouter = Router();
publicWidgetRouter.options(['/config', '/session'], (req, res) => { try { cors(req, res); res.setHeader('Access-Control-Allow-Methods', req.path === '/session' ? 'POST, OPTIONS' : 'GET, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.setHeader('Access-Control-Max-Age', '600'); res.status(204).end(); } catch (e) { fail(res, e); } });
publicWidgetRouter.get('/config', publicWidgetConfigRateLimiter, async (req, res) => { try { const origin = cors(req, res); res.json(await WidgetService.publicConfig(String(req.query.key || ''), origin)); } catch (e) { fail(res, e); } });
publicWidgetRouter.post('/session', publicWidgetSessionRateLimiter, async (req, res) => { try { const origin = cors(req, res); const body = sessionInput.parse(req.body); const cookie = req.header('Cookie')?.match(/(?:^|;\s*)wws=([^;]+)/)?.[1]; const bearer = req.header('Authorization')?.match(/^WidgetSession (wst_[A-Za-z0-9_-]+)$/)?.[1]; const result = await WidgetService.bootstrap(body.widget_key, origin, body.bootstrap_id, bearer || cookie); res.setHeader('Set-Cookie', `wws=${result.session_token}; Path=/api/v1/public/widget; Max-Age=86400; Secure; HttpOnly; SameSite=None; Partitioned`); res.status(201).json(result); } catch (e) { fail(res, e); } });

export const publicWidgetConversationRouter = Router();
publicWidgetConversationRouter.use((req, res, next) => {
  try {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID');
      res.setHeader('Access-Control-Max-Age', '600');
      res.status(204).end();
      return;
    }
    next();
  } catch (error) {
    fail(res, error);
  }
});
publicWidgetConversationRouter.use(authenticateWidgetSession);
const sessionOf = (req: WidgetSessionRequest) => req.widgetSession!;
publicWidgetConversationRouter.get('/lead-capture/config',publicWidgetLeadRateLimiter,async(req:WidgetSessionRequest,res)=>{try{res.json({lead_capture:await WidgetLeadService.config(sessionOf(req))});}catch(e){fail(res,e);}});
publicWidgetConversationRouter.get('/lead-capture',publicWidgetLeadRateLimiter,async(req:WidgetSessionRequest,res)=>{try{res.json({capture:await WidgetLeadService.inspect(sessionOf(req))});}catch(e){fail(res,e);}});
publicWidgetConversationRouter.put('/lead-capture',publicWidgetLeadRateLimiter,async(req:WidgetSessionRequest,res)=>{try{const result=await WidgetLeadService.act(sessionOf(req),leadSubmit.parse(req.body),'granted');res.status(result.duplicate?200:201).json(result);}catch(e){fail(res,e);}});
publicWidgetConversationRouter.patch('/lead-capture',publicWidgetLeadRateLimiter,async(req:WidgetSessionRequest,res)=>{try{res.json(await WidgetLeadService.act(sessionOf(req),leadSubmit.parse(req.body),'corrected'));}catch(e){fail(res,e);}});
publicWidgetConversationRouter.post('/lead-capture/withdraw',publicWidgetLeadRateLimiter,async(req:WidgetSessionRequest,res)=>{try{res.json({capture:await WidgetLeadService.lifecycle(sessionOf(req),leadAction.parse(req.body).operation_id,'withdrawn')});}catch(e){fail(res,e);}});
publicWidgetConversationRouter.post('/lead-capture/deletion-request',publicWidgetLeadRateLimiter,async(req:WidgetSessionRequest,res)=>{try{res.status(202).json({capture:await WidgetLeadService.lifecycle(sessionOf(req),leadAction.parse(req.body).operation_id,'deletion_requested')});}catch(e){fail(res,e);}});
publicWidgetConversationRouter.post('/start', async (req: WidgetSessionRequest, res) => { try {
  const session=sessionOf(req); const body=widgetStartSchema.parse(req.body || {}); const started=await WidgetService.startConversation(session, String(req.header('X-Request-ID')||''), body.locale);
  const conversation=await ConversationService.get(session.tenantId, started.conversation.id); res.status(started.created?201:200).json({conversation:publicConversation(conversation),created:started.created});
} catch(e){ fail(res,e); } });
publicWidgetConversationRouter.get('/:conversationId/messages', async (req: WidgetSessionRequest,res) => { try {
  const session=sessionOf(req); const conversationId=z.string().uuid().parse(req.params.conversationId); await WidgetService.authorizeConversation(session,conversationId);
  res.json({ ...await ConversationService.customerMessages(session.tenantId,conversationId,widgetHistoryQuerySchema.parse(req.query)), customer_status: await WidgetService.customerStatus(session,conversationId) });
} catch(e){ fail(res,e); } });
publicWidgetConversationRouter.get('/:conversationId/status', async (req: WidgetSessionRequest,res) => { try {
  const session=sessionOf(req); const id=z.string().uuid().parse(req.params.conversationId); await WidgetService.authorizeConversation(session,id); res.json(await WidgetService.customerStatus(session,id));
} catch(e){ fail(res,e); } });
publicWidgetConversationRouter.post('/:conversationId/messages', async (req: WidgetSessionRequest,res) => { try {
  const session=sessionOf(req); const id=z.string().uuid().parse(req.params.conversationId); await WidgetService.authorizeConversation(session,id);
  const body=widgetSendSchema.parse(req.body); const result=await ConversationService.send(session.tenantId,id,{userId:'',role:'customer',requestId:String(req.header('X-Request-ID')||'')},body,{prepare:RetrievalService.prepare});
  const conversation=await ConversationService.get(session.tenantId,id);const history=await ConversationService.customerMessages(session.tenantId,id,{limit:10});const customerStatus=await WidgetService.customerStatus(session,id);
  res.status(result.duplicate?200:201).json({contract_version:'widget-message-v1',duplicate:result.duplicate,conversation:publicConversation(conversation),...history,customer_status:customerStatus});
 } catch(e){ conversationFail(req,res,e); } });
publicWidgetConversationRouter.post('/:conversationId/cancel', async (req: WidgetSessionRequest,res) => { try {
  const session=sessionOf(req); const id=z.string().uuid().parse(req.params.conversationId); await WidgetService.authorizeConversation(session,id);
  const body=cancelInput.parse(req.body); res.json(await ConversationService.cancel(session.tenantId,id,{userId:'',role:'customer',requestId:String(req.header('X-Request-ID')||'')},body.operation_id));
} catch(e){ conversationFail(req,res,e); } });
publicWidgetConversationRouter.post('/:conversationId/realtime-ticket', async (req: WidgetSessionRequest,res) => { try {
  const session=sessionOf(req); const id=z.string().uuid().parse(req.params.conversationId); await WidgetService.authorizeConversation(session,id); res.status(201).json(await WidgetService.createRealtimeTicket({tenantId:session.tenantId,installationId:session.installationId,sessionId:session.sessionId,origin:session.origin},id));
} catch(e){ fail(res,e); } });
publicWidgetConversationRouter.get('/:conversationId/events', async (req: WidgetSessionRequest,res) => { try {
  const session=sessionOf(req); const id=z.string().uuid().parse(req.params.conversationId); await WidgetService.authorizeConversation(session,id);
  const after=Math.min(Math.max(Number(req.query.after_cursor||0),0),Number.MAX_SAFE_INTEGER); res.json({events:await WidgetService.recoverEvents(session,id,after)});
} catch(e){ fail(res,e); } });

export const widgetManagementRouter = Router();
widgetManagementRouter.use(authenticateJwt, tenantRateLimiter);
const context = (req: AuthenticatedRequest) => ({ actorId: req.user!.userId, actorRole: req.user!.role, ipAddress: req.ip, requestId: String(req.header('X-Request-ID') || '') });
widgetManagementRouter.get('/', async (req: AuthenticatedRequest, res) => res.json({ installations: await WidgetService.list(req.tenantId!) }));
widgetManagementRouter.get('/lead-contact/:conversationId',requireRoles('owner','admin','agent'),async(req:AuthenticatedRequest,res)=>{try{res.json({contact:await WidgetLeadService.authorizedContact(req.tenantId!,z.string().uuid().parse(req.params.conversationId),{userId:req.user!.userId,role:req.user!.role})});}catch(e){managementFail(res,e);}});
widgetManagementRouter.post('/', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.status(201).json(await WidgetService.create(req.tenantId!, installationInput.parse(req.body), context(req))); } catch (e) { managementFail(res, e); } });
widgetManagementRouter.patch('/:id', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { const id=z.string().uuid().parse(req.params.id),body=updateInput.parse(req.body);const installation=await WidgetService.update(req.tenantId!,id,body,context(req));const leadCapture=body.lead_capture?await WidgetLeadService.configure(req.tenantId!,id,body.lead_capture,req.user!.userId):undefined;res.json({installation:leadCapture?{...installation,lead_capture:leadCapture}:installation}); } catch (e) { managementFail(res, e); } });
widgetManagementRouter.put('/:id/lead-capture',requireRoles('owner','admin'),async(req:AuthenticatedRequest,res)=>{try{res.json({lead_capture:await WidgetLeadService.configure(req.tenantId!,z.string().uuid().parse(req.params.id),leadConfigInput.parse(req.body),req.user!.userId)});}catch(e){managementFail(res,e);}});
widgetManagementRouter.post('/:id/rotate', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.json(await WidgetService.rotate(req.tenantId!, z.string().uuid().parse(req.params.id), context(req))); } catch (e) { managementFail(res, e); } });
widgetManagementRouter.delete('/:id', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res) => { try { res.json(await WidgetService.revoke(req.tenantId!, z.string().uuid().parse(req.params.id), context(req))); } catch (e) { managementFail(res, e); } });
