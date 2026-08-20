import { Router,Response } from 'express';
import { conversationCreateSchema,conversationIdSchema,conversationListSchema,conversationMessagesQuerySchema,conversationSendSchema,conversationUpdateSchema } from '@ai-saas/shared';
import { authenticateJwt,requireRoles,type AuthenticatedRequest } from '../../middleware/auth.middleware.js';
import { tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { ConversationService } from './conversation.service.js';
import { InboxService } from '../operations/inbox.service.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { diagnosticError, diagnosticLog } from '../../utils/diagnostic-log.js';

export const conversationRouter=Router();
conversationRouter.use(authenticateJwt,tenantRateLimiter);
function actor(req:AuthenticatedRequest){return{userId:req.user!.userId,role:req.user!.role,requestId:String(req.header('X-Request-ID')||'')};}
function fail(req:AuthenticatedRequest,res:Response,error:unknown){const validation=(error as any)?.name==='ZodError';const status=validation?400:Number((error as any)?.statusCode)||400;diagnosticLog('conversation_request_failed',{...Object.entries(diagnosticError(error)).reduce((out,[key,value])=>({...out,[key]:value}),{}) as any,method:req.method,endpoint:req.path,request_id:String(req.header('X-Request-ID')||''),tenant_id:req.tenantId||null,user_id:req.user?.userId||null,status_code:status,validation});res.status(status).json({error:validation?'Validation Error':(error as Error).message});}

conversationRouter.get('/',async(req:AuthenticatedRequest,res:Response)=>{try{res.json(await ConversationService.list(req.tenantId!,conversationListSchema.parse(req.query)));}catch(e){fail(req,res,e);}});
conversationRouter.post('/',requireRoles('owner','admin','agent'),async(req:AuthenticatedRequest,res:Response)=>{try{res.status(201).json({conversation:await ConversationService.create(req.tenantId!,actor(req),conversationCreateSchema.parse(req.body))});}catch(e){fail(req,res,e);}});
conversationRouter.get('/:conversationId',async(req:AuthenticatedRequest,res:Response)=>{try{res.json({conversation:await ConversationService.get(req.tenantId!,conversationIdSchema.parse(req.params.conversationId))});}catch(e){fail(req,res,e);}});
conversationRouter.get('/:conversationId/messages',async(req:AuthenticatedRequest,res:Response)=>{try{const id=conversationIdSchema.parse(req.params.conversationId);await InboxService.authorize(req.tenantId!,id,actor(req),true);res.json(await ConversationService.messages(req.tenantId!,id,conversationMessagesQuerySchema.parse(req.query)));}catch(e){fail(req,res,e);}});
conversationRouter.post('/:conversationId/messages',requireRoles('owner','admin','agent'),async(req:AuthenticatedRequest,res:Response)=>{try{res.json(await ConversationService.send(req.tenantId!,conversationIdSchema.parse(req.params.conversationId),actor(req),conversationSendSchema.parse(req.body),{prepare:RetrievalService.prepare}));}catch(e){fail(req,res,e);}});
conversationRouter.patch('/:conversationId',requireRoles('owner','admin'),async(req:AuthenticatedRequest,res:Response)=>{try{res.json({conversation:await ConversationService.updateState(req.tenantId!,conversationIdSchema.parse(req.params.conversationId),actor(req),conversationUpdateSchema.parse(req.body))});}catch(e){fail(req,res,e);}});
conversationRouter.post('/:conversationId/reset',requireRoles('owner','admin','agent'),async(req:AuthenticatedRequest,res:Response)=>{try{res.status(201).json({conversation:await ConversationService.reset(req.tenantId!,conversationIdSchema.parse(req.params.conversationId),actor(req))});}catch(e){fail(req,res,e);}});
conversationRouter.post('/:conversationId/archive',requireRoles('owner','admin','agent'),async(req:AuthenticatedRequest,res:Response)=>{try{res.json({conversation:await ConversationService.updateState(req.tenantId!,conversationIdSchema.parse(req.params.conversationId),actor(req),{lifecycle_status:'archived'})});}catch(e){fail(req,res,e);}});
conversationRouter.delete('/:conversationId',requireRoles('owner','admin'),async(req:AuthenticatedRequest,res:Response)=>{try{res.status(202).json(await ConversationService.requestDeletion(req.tenantId!,conversationIdSchema.parse(req.params.conversationId),actor(req)));}catch(e){fail(req,res,e);}});
