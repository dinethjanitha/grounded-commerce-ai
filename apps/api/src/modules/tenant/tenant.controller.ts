import crypto from 'node:crypto';
import { Request, Response, Router } from 'express';
import {
  acceptInvitationSchema, createInvitationSchema, invitationIdSchema, memberIdSchema,
  createKnowledgeItemSchema, knowledgeIdSchema, knowledgeListQuerySchema, bulkPublishKnowledgeSchema, paginationSchema,
  tenantUpdateSchema, updateKnowledgeItemSchema, updateMemberSchema,
  documentUploadInitSchema, documentUploadCompleteSchema,
  catalogImportIdSchema, catalogRowIdSchema, catalogImportListQuerySchema, catalogRowsQuerySchema,
  catalogMappingUpdateSchema, catalogCorrectionSchema,
  faqImportIdSchema, faqPairIdSchema, faqImportListQuerySchema, faqPairsQuerySchema,
  faqMappingUpdateSchema, faqCorrectionSchema, faqDecisionSchema,
  documentImportIdSchema, documentChunkIdSchema, documentJobIdSchema, documentImportListQuerySchema,
  documentChunksQuerySchema, documentMetadataUpdateSchema, documentChunkCorrectionSchema, documentChunkDecisionSchema,
  assistantProfileSchema,
  assistantBehaviorPolicySchema,
  agentProfileUpdateSchema, agentPresenceUpdateSchema, agentListQuerySchema,
} from '@ai-saas/shared';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../../middleware/auth.middleware.js';
import { publicAuthRateLimiter, tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { TenantService } from './tenant.service.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { DocumentService } from '../documents/document.service.js';
import { CatalogService } from '../documents/catalog.service.js';
import { FaqService } from '../documents/faq.service.js';
import { DocumentImportService } from '../documents/document-import.service.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { GenerationService } from '../generation/generation.service.js';
import { UsageService } from '../usage/usage.service.js';
import { AssistantProfileService } from '../assistant/assistant-profile.service.js';
import { z } from 'zod';
import { AgentService } from './agent.service.js';
import { AssistantBehaviorService } from '../assistant/assistant-behavior.service.js';
import { WhatsAppConnectionService } from '../integrations/whatsapp/whatsapp-connection.service.js';
import { env } from '../../config/env.js';
import { DashboardOverviewService } from './dashboard-overview.service.js';

export const publicTenantRouter = Router();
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
  const requestedStatus = error && typeof error === 'object' ? Number((error as { statusCode?: number }).statusCode) : 0;
  const status = Number.isInteger(requestedStatus) && requestedStatus >= 400 && requestedStatus <= 599 ? requestedStatus : 400;
  res.status(validation ? 400 : status).json({ error: validation ? 'Validation Error' : ((error as Error).message || fallback) });
}

publicTenantRouter.post('/invitations/accept', publicAuthRateLimiter, async (req: Request, res: Response) => {
  try { res.status(201).json({ user: await TenantService.acceptInvitation(acceptInvitationSchema.parse(req.body)) }); }
  catch (error) { sendError(res, error, 'Invitation acceptance failed.'); }
});

tenantRouter.use(authenticateJwt, tenantRateLimiter);

tenantRouter.get('/assistant/runtime', async (_req: AuthenticatedRequest, res: Response) => {
  res.json({ contract_version: 'agent-runtime-v1', mode: env.AGENT_RUNTIME, production_enabled: false, capabilities: { bounded_graph: true, typed_tool_gateway: true, retrieval_resolution: true, natural_composition: true, step_telemetry: true }, limits: { max_tool_iterations: 3, max_graph_steps: 24, max_response_repairs: 1 }, rollout: 'opt_in_foundation' });
});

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

tenantRouter.get('/assistant-profile', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AssistantProfileService.get(req.tenantId!) }); }
  catch (error) { sendError(res,error,'Assistant profile could not be loaded.'); }
});
tenantRouter.patch('/assistant-profile', requireRoles('owner','admin'), async (req: AuthenticatedRequest,res: Response) => {
  try { res.json({ profile: await AssistantProfileService.update(req.tenantId!,{userId:req.user!.userId,requestId:String(req.header('X-Request-ID')||'')},assistantProfileSchema.parse(req.body)) }); }
  catch (error) { sendError(res,error,'Assistant profile could not be updated.'); }
});
tenantRouter.get('/assistant-behavior', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ policy: await AssistantBehaviorService.get(req.tenantId!) }); }
  catch (error) { sendError(res, error, 'Assistant behavior could not be loaded.'); }
});
tenantRouter.put('/assistant-behavior', requireRoles('owner','admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ policy: await AssistantBehaviorService.update(req.tenantId!, { userId: req.user!.userId, requestId: String(req.header('X-Request-ID') || '') }, assistantBehaviorPolicySchema.parse(req.body)) }); }
  catch (error) { sendError(res, error, 'Assistant behavior could not be updated.'); }
});

function knowledgeContext(req: AuthenticatedRequest) {
  return { actorId: req.user!.userId, ipAddress: req.ip, requestId: String(req.header('X-Request-ID') || '') };
}

const retrievalSearchSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  limit: z.coerce.number().int().min(1).max(20).default(5),
  filters: z.object({
    knowledge_kind: z.enum(['product', 'faq', 'policy', 'article']).optional(),
    category: z.string().trim().min(1).max(200).optional(),
    source: z.string().trim().min(1).max(500).optional(),
    language: z.string().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/).optional(),
    availability: z.string().trim().min(1).max(100).optional(),
  }).default({}),
  exact_match: z.boolean().default(true),
  strategy: z.enum(['hybrid', 'reranked']).default('hybrid'),
}).strict();

const groundedPrepareSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  channel: z.enum(['web', 'whatsapp']).default('web'),
  locale: z.string().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/).default('en'),
}).strict();

const groundedRespondSchema = groundedPrepareSchema.extend({
  operation_id: z.string().uuid(),
}).strict();
const usageRangeSchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).strict();
const usageBudgetSchema = z.object({
  budget_usd: z.string().regex(/^\d+(?:\.\d{1,2})?$/).nullable(),
}).strict();
const dashboardOverviewQuerySchema = z.object({
  days: z.coerce.number().int().refine((value) => [7, 30, 90].includes(value)).default(7),
}).strict();
const whatsappConnectionSchema = z.object({
  business_account_id: z.string().trim().min(1).max(128),
  phone_number_id: z.string().trim().min(1).max(128),
  access_token: z.string().trim().min(20).max(4096),
  display_phone_number: z.string().trim().max(64).nullable().optional(),
  verified_name: z.string().trim().max(200).nullable().optional(),
  token_expires_at: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();
const whatsappConnectionUpdateSchema = whatsappConnectionSchema.partial().extend({ status: z.enum(['active','pending','disconnected','error']).optional() }).strict();
const whatsappConnectionIdSchema = z.object({ id: z.string().uuid() });

tenantRouter.get('/whatsapp-connections', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ connections: await WhatsAppConnectionService.list(req.tenantId!) }); }
  catch (error) { sendError(res, error, 'WhatsApp connections could not be loaded.'); }
});
tenantRouter.post('/whatsapp-connections', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.status(201).json({ connection: await WhatsAppConnectionService.create(req.tenantId!, whatsappConnectionSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'WhatsApp connection could not be created.'); }
});
tenantRouter.patch('/whatsapp-connections/:id', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { const id = whatsappConnectionIdSchema.parse(req.params).id; res.json({ connection: await WhatsAppConnectionService.update(req.tenantId!, id, whatsappConnectionUpdateSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'WhatsApp connection could not be updated.'); }
});
tenantRouter.post('/whatsapp-connections/:id/disconnect', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { const id = whatsappConnectionIdSchema.parse(req.params).id; res.json({ connection: await WhatsAppConnectionService.disconnect(req.tenantId!, id, auditContext(req)) }); }
  catch (error) { sendError(res, error, 'WhatsApp connection could not be disconnected.'); }
});

tenantRouter.post('/retrieval/search', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const payload = retrievalSearchSchema.parse(req.body);
    const requestId = String(req.header('X-Request-ID') || crypto.randomUUID());
    res.setHeader('X-Request-ID', requestId);
    res.json(await RetrievalService.search(req.tenantId!, payload, requestId));
  } catch (error) { sendError(res, error, 'Retrieval search failed.'); }
});

tenantRouter.post('/assistant/prepare', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const payload = groundedPrepareSchema.parse(req.body);
    const requestId = String(req.header('X-Request-ID') || crypto.randomUUID());
    res.setHeader('X-Request-ID', requestId);
    const tenant = await TenantService.getTenant(req.tenantId!);
    const prepared = await RetrievalService.prepare(req.tenantId!, { ...payload, brandName: tenant.name }, requestId);
    res.json({ contract: { template_version: prepared.request.template_version, channel: prepared.request.channel, locale: prepared.request.locale, state: prepared.request.state, evidence_count: prepared.request.evidence_references.length }, preview: prepared.preview });
  } catch (error) { sendError(res, error, 'Response preparation failed.'); }
});

tenantRouter.post('/assistant/respond', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const payload = groundedRespondSchema.parse(req.body);
    const requestId = String(req.header('X-Request-ID') || crypto.randomUUID());
    res.setHeader('X-Request-ID', requestId);
    const tenant = await TenantService.getTenant(req.tenantId!);
    res.json(await GenerationService.respond(req.tenantId!, { query: payload.query, channel: payload.channel, locale: payload.locale, brandName: tenant.name }, requestId, payload.operation_id));
  } catch (error) { sendError(res, error, 'Answer generation failed.'); }
});

tenantRouter.get('/usage/summary', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const range = usageRangeSchema.parse(req.query);
    const to = range.to || new Date(Date.now() + 24 * 60 * 60 * 1000);
    const from = range.from || new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (from >= to || to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000) throw new Error('Usage date range is invalid.');
    res.json(await UsageService.tenantSummary(req.tenantId!, from, to));
  } catch (error) { sendError(res, error, 'Usage summary could not be loaded.'); }
});

tenantRouter.get('/dashboard/overview', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { days } = dashboardOverviewQuerySchema.parse(req.query);
    res.json(await DashboardOverviewService.get(req.tenantId!, req.user!.userId, days as 7 | 30 | 90));
  } catch (error) { sendError(res, error, 'Dashboard overview could not be loaded.'); }
});

tenantRouter.patch('/usage/budget', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { budget_usd } = usageBudgetSchema.parse(req.body);
    const tenant = await TenantService.getTenant(req.tenantId!);
    const settings = { ...(tenant.settings || {}) } as Record<string, unknown>;
    if (budget_usd === null) delete settings.ai_budget_usd; else settings.ai_budget_usd = budget_usd;
    const updated = await TenantService.updateTenant(req.tenantId!, { settings }, auditContext(req));
    res.json({ budget_usd: (updated.settings as Record<string, unknown>).ai_budget_usd || null });
  } catch (error) { sendError(res, error, 'Usage budget could not be updated.'); }
});

tenantRouter.get('/knowledge', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await KnowledgeService.list(req.tenantId!, knowledgeListQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Knowledge listing failed.'); }
});

tenantRouter.post('/knowledge', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.status(201).json({ item: await KnowledgeService.create(req.tenantId!, createKnowledgeItemSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Knowledge item creation failed.'); }
});

tenantRouter.post('/knowledge/bulk-publish', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await KnowledgeService.bulkPublish(req.tenantId!, bulkPublishKnowledgeSchema.parse(req.body).item_ids, knowledgeContext(req))); }
  catch (error) { sendError(res, error, 'Knowledge items could not be published.'); }
});

tenantRouter.get('/knowledge-index/status', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await KnowledgeService.indexStatus(req.tenantId!)); }
  catch (error) { sendError(res,error,'Index status could not be loaded.'); }
});

tenantRouter.post('/knowledge-index/jobs/:jobId/retry', requireRoles('owner','admin'), async (req: AuthenticatedRequest,res: Response) => {
  try { res.json({ job: await KnowledgeService.retryIndexJob(req.tenantId!,knowledgeIdSchema.parse(req.params.jobId),knowledgeContext(req)) }); }
  catch (error) { sendError(res,error,'Index job could not be retried.'); }
});

tenantRouter.post('/documents/upload-init', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.status(201).json(await DocumentService.initiate(req.tenantId!, documentUploadInitSchema.parse(req.body))); }
  catch (error) { sendError(res, error, 'Document upload could not be initiated.'); }
});

tenantRouter.post('/documents/upload-complete', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await DocumentService.complete(req.tenantId!, documentUploadCompleteSchema.parse(req.body).document_id)); }
  catch (error) { sendError(res, error, 'Document upload could not be completed.'); }
});

tenantRouter.get('/catalog-imports', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await CatalogService.list(req.tenantId!, catalogImportListQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Catalog imports could not be loaded.'); }
});

tenantRouter.get('/catalog-imports/:importId', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await CatalogService.get(req.tenantId!, catalogImportIdSchema.parse(req.params.importId), catalogRowsQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Catalog import could not be loaded.'); }
});

tenantRouter.patch('/catalog-imports/:importId/mapping', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ import: await CatalogService.updateMapping(req.tenantId!, catalogImportIdSchema.parse(req.params.importId), catalogMappingUpdateSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Catalog mapping could not be updated.'); }
});

tenantRouter.patch('/catalog-imports/:importId/rows/:rowId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ row: await CatalogService.correctRow(req.tenantId!, catalogImportIdSchema.parse(req.params.importId), catalogRowIdSchema.parse(req.params.rowId), catalogCorrectionSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Catalog row could not be corrected.'); }
});

tenantRouter.post('/catalog-imports/:importId/confirm', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await CatalogService.confirm(req.tenantId!, catalogImportIdSchema.parse(req.params.importId), knowledgeContext(req))); }
  catch (error) { sendError(res, error, 'Catalog import could not be confirmed.'); }
});

tenantRouter.post('/catalog-imports/:importId/cancel', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ import: await CatalogService.cancel(req.tenantId!, catalogImportIdSchema.parse(req.params.importId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Catalog import could not be cancelled.'); }
});

tenantRouter.get('/faq-imports', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await FaqService.list(req.tenantId!, faqImportListQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'FAQ imports could not be loaded.'); }
});

tenantRouter.get('/faq-imports/:importId', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await FaqService.get(req.tenantId!, faqImportIdSchema.parse(req.params.importId), faqPairsQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'FAQ import could not be loaded.'); }
});

tenantRouter.patch('/faq-imports/:importId/mapping', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ import: await FaqService.updateMapping(req.tenantId!, faqImportIdSchema.parse(req.params.importId), faqMappingUpdateSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'FAQ mapping could not be updated.'); }
});

tenantRouter.patch('/faq-imports/:importId/pairs/:pairId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ pair: await FaqService.correctPair(req.tenantId!, faqImportIdSchema.parse(req.params.importId), faqPairIdSchema.parse(req.params.pairId), faqCorrectionSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'FAQ pair could not be corrected.'); }
});

tenantRouter.patch('/faq-imports/:importId/pairs/:pairId/decision', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { const dto = faqDecisionSchema.parse(req.body); res.json({ pair: await FaqService.decidePair(req.tenantId!, faqImportIdSchema.parse(req.params.importId), faqPairIdSchema.parse(req.params.pairId), dto.decision, knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'FAQ review decision could not be saved.'); }
});

tenantRouter.post('/faq-imports/:importId/confirm', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await FaqService.confirm(req.tenantId!, faqImportIdSchema.parse(req.params.importId), knowledgeContext(req))); }
  catch (error) { sendError(res, error, 'FAQ import could not be confirmed.'); }
});

tenantRouter.post('/faq-imports/:importId/publish', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await KnowledgeService.publishFaqImport(req.tenantId!, faqImportIdSchema.parse(req.params.importId), knowledgeContext(req))); }
  catch (error) { sendError(res, error, 'FAQ knowledge could not be published.'); }
});

tenantRouter.post('/faq-imports/:importId/cancel', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ import: await FaqService.cancel(req.tenantId!, faqImportIdSchema.parse(req.params.importId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'FAQ import could not be cancelled.'); }
});

tenantRouter.get('/document-imports', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await DocumentImportService.list(req.tenantId!, documentImportListQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Document imports could not be loaded.'); }
});
tenantRouter.get('/document-imports/:importId', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await DocumentImportService.get(req.tenantId!, documentImportIdSchema.parse(req.params.importId), documentChunksQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Document import could not be loaded.'); }
});
tenantRouter.patch('/document-imports/:importId/metadata', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ import: await DocumentImportService.updateMetadata(req.tenantId!, documentImportIdSchema.parse(req.params.importId), documentMetadataUpdateSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Document metadata could not be updated.'); }
});
tenantRouter.patch('/document-imports/:importId/chunks/:chunkId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ chunk: await DocumentImportService.correctChunk(req.tenantId!, documentImportIdSchema.parse(req.params.importId), documentChunkIdSchema.parse(req.params.chunkId), documentChunkCorrectionSchema.parse(req.body), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Document chunk could not be corrected.'); }
});
tenantRouter.patch('/document-imports/:importId/chunks/:chunkId/decision', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { const dto = documentChunkDecisionSchema.parse(req.body); res.json({ chunk: await DocumentImportService.decideChunk(req.tenantId!, documentImportIdSchema.parse(req.params.importId), documentChunkIdSchema.parse(req.params.chunkId), dto.decision, knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Document chunk decision could not be saved.'); }
});
tenantRouter.post('/document-imports/:importId/confirm', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await DocumentImportService.confirm(req.tenantId!, documentImportIdSchema.parse(req.params.importId), knowledgeContext(req))); }
  catch (error) { sendError(res, error, 'Document import could not be confirmed.'); }
});
tenantRouter.post('/document-imports/:importId/cancel', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ import: await DocumentImportService.cancel(req.tenantId!, documentImportIdSchema.parse(req.params.importId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Document import could not be cancelled.'); }
});
tenantRouter.post('/document-import-jobs/:jobId/retry', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ job: await DocumentImportService.retry(req.tenantId!, documentJobIdSchema.parse(req.params.jobId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Document import could not be retried.'); }
});
tenantRouter.post('/document-import-jobs/:jobId/cancel', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ job: await DocumentImportService.cancelJob(req.tenantId!, documentJobIdSchema.parse(req.params.jobId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Document ingestion job could not be cancelled.'); }
});

tenantRouter.get('/knowledge/:itemId', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await KnowledgeService.get(req.tenantId!, knowledgeIdSchema.parse(req.params.itemId))); }
  catch (error) { sendError(res, error, 'Knowledge item could not be loaded.'); }
});

tenantRouter.patch('/knowledge/:itemId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await KnowledgeService.update(req.tenantId!, knowledgeIdSchema.parse(req.params.itemId), updateKnowledgeItemSchema.parse(req.body), knowledgeContext(req)) ); }
  catch (error) { sendError(res, error, 'Knowledge item update failed.'); }
});

tenantRouter.post('/knowledge/:itemId/publish', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ item: await KnowledgeService.publish(req.tenantId!, knowledgeIdSchema.parse(req.params.itemId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Knowledge publication failed.'); }
});

tenantRouter.post('/knowledge/:itemId/archive', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ item: await KnowledgeService.archive(req.tenantId!, knowledgeIdSchema.parse(req.params.itemId), knowledgeContext(req)) }); }
  catch (error) { sendError(res, error, 'Knowledge archive failed.'); }
});

tenantRouter.post('/knowledge/:itemId/reindex', requireRoles('owner','admin'), async (req: AuthenticatedRequest,res: Response) => {
  try { res.json({ job: await KnowledgeService.requestReindex(req.tenantId!,knowledgeIdSchema.parse(req.params.itemId),knowledgeContext(req)) }); }
  catch (error) { sendError(res,error,'Knowledge could not be re-indexed.'); }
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

tenantRouter.get('/agents/me', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AgentService.getOrCreate(req.tenantId!, req.user!.userId) }); }
  catch (error) { sendError(res, error, 'Agent profile could not be loaded.'); }
});
tenantRouter.patch('/agents/me/presence', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AgentService.updatePresence(req.tenantId!, req.user!.userId, agentPresenceUpdateSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Presence could not be updated.'); }
});
tenantRouter.patch('/agents/me/heartbeat', async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AgentService.heartbeat(req.tenantId!, req.user!.userId, auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Heartbeat could not be recorded.'); }
});
tenantRouter.get('/agents', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await AgentService.list(req.tenantId!, agentListQuerySchema.parse(req.query))); }
  catch (error) { sendError(res, error, 'Agent profiles could not be loaded.'); }
});
tenantRouter.get('/agents/:agentId', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AgentService.getOrCreate(req.tenantId!, memberIdSchema.parse(req.params.agentId)) }); }
  catch (error) { sendError(res, error, 'Agent profile could not be loaded.'); }
});
tenantRouter.patch('/agents/:agentId/profile', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AgentService.updateProfile(req.tenantId!, memberIdSchema.parse(req.params.agentId), agentProfileUpdateSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Agent profile could not be updated.'); }
});
tenantRouter.patch('/agents/:agentId/presence', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try { res.json({ profile: await AgentService.updatePresence(req.tenantId!, memberIdSchema.parse(req.params.agentId), agentPresenceUpdateSchema.parse(req.body), auditContext(req)) }); }
  catch (error) { sendError(res, error, 'Agent presence could not be updated.'); }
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
