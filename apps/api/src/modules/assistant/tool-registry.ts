import crypto from 'node:crypto';
import { assistantToolResultSchema, type AssistantToolResult, withTenantContext } from '@ai-saas/shared';
import { z } from 'zod';
import { RetrievalService, RetrievalServiceError } from '../retrieval/retrieval.service.js';
import { HandoffService } from '../operations/handoff.service.js';

type Context={tenantId:string;conversationId:string;operationId:string;requestId:string;role:string};
type Tool<I,O>={name:'knowledge.search'|'catalog.search'|'products.compare'|'handoff.check_availability'|'handoff.request';input:z.ZodType<I>;output:z.ZodType<O>;roles:string[];timeoutMs:number;execute:(input:I,context:Context)=>Promise<O>};
const customerAssistantRoles=['owner','admin','agent','customer'];
const searchInput=z.object({query:z.string().trim().min(1).max(2000),locale:z.string().max(10)}).strict();
const searchOutput=z.object({evidence:z.array(z.unknown()).max(10)}).strict();
const handoffInput=z.object({reason:z.enum(['customer_requested','policy_required'])}).strict();
const handoffOutput=z.object({available:z.boolean(),eligible_agent_count:z.number().int().nonnegative().optional(),requested:z.boolean(),assigned:z.literal(false),takeover:z.literal(false).optional(),message:z.string().max(300).optional()}).strict();

export class ToolRegistry{
  private readonly tools=new Map<string,Tool<any,any>>();
  constructor(){
    this.register({name:'knowledge.search',input:searchInput,output:searchOutput,roles:customerAssistantRoles,timeoutMs:15_000,execute:async(input,ctx)=>{const collection=/catalog available options/i.test(input.query);const result:any=await RetrievalService.search(ctx.tenantId,{query:input.query,limit:collection?10:3,filters:collection?{knowledge_kind:'product'}:undefined,exact_match:!collection,strategy:'reranked'},ctx.requestId);return{evidence:result.results||[]};}});
    this.register({name:'catalog.search',input:searchInput,output:searchOutput,roles:customerAssistantRoles,timeoutMs:15_000,execute:async(input,ctx)=>{const result:any=await RetrievalService.search(ctx.tenantId,{query:input.query,limit:10,filters:{knowledge_kind:'product'},exact_match:false,strategy:'reranked'},ctx.requestId);return{evidence:result.results||[]};}});
    this.register({name:'products.compare',input:searchInput,output:searchOutput,roles:customerAssistantRoles,timeoutMs:15_000,execute:async(input,ctx)=>{const result:any=await RetrievalService.search(ctx.tenantId,{query:input.query,limit:3,filters:{knowledge_kind:'product'},exact_match:true,strategy:'reranked'},ctx.requestId);return{evidence:result.results||[]};}});
    this.register({name:'handoff.check_availability',input:handoffInput,output:handoffOutput,roles:customerAssistantRoles,timeoutMs:2_000,execute:async(_input,ctx)=>{const policy=await HandoffService.getPolicy(ctx.tenantId);const conversation=await withTenantContext(ctx.tenantId,async(sql:any)=>{const [row]=await sql`SELECT id,channel,locale FROM conversations WHERE tenant_id=${ctx.tenantId} AND id=${ctx.conversationId}`;return row;});const queue=conversation?await HandoffService.chooseQueue(ctx.tenantId,conversation,policy):null;return await HandoffService.availability(ctx.tenantId,ctx.conversationId,queue);}});
    this.register({name:'handoff.request',input:handoffInput,output:handoffOutput,roles:customerAssistantRoles,timeoutMs:3_000,execute:async(_input,ctx)=>{const result:any=await HandoffService.request(ctx.tenantId,{conversationId:ctx.conversationId,operationId:ctx.operationId,triggerType:'explicit_request',reasonCode:'CUSTOMER_REQUESTED_HANDOFF',actor:{type:'system'}});return {available:result.availability?.available||false,eligible_agent_count:result.availability?.eligible_agent_count||0,requested:Boolean(result.requested),assigned:false as const,takeover:false as const,message:result.message};}});
  }
  register<I,O>(tool:Tool<I,O>){this.tools.set(tool.name,tool);}
  async execute(name:Tool<any,any>['name'],input:unknown,context:Context):Promise<AssistantToolResult>{
    const started=performance.now();const requestId=crypto.randomUUID();const tool=this.tools.get(name);
    if(!tool||!tool.roles.includes(context.role))return assistantToolResultSchema.parse({request_id:requestId,name,status:'denied',output:null,error_code:'TOOL_NOT_AUTHORIZED',duration_ms:Math.round(performance.now()-started),audit:{authorized:false,idempotent:true,usage_attributed:true}});
    try{const parsed=tool.input.parse(input);const output=await Promise.race([tool.execute(parsed,context),new Promise((_,reject)=>setTimeout(()=>reject(new Error('TOOL_TIMEOUT')),tool.timeoutMs))]);return assistantToolResultSchema.parse({request_id:requestId,name,status:'completed',output:tool.output.parse(output),error_code:null,duration_ms:Math.round(performance.now()-started),audit:{authorized:true,idempotent:true,usage_attributed:true}});}catch(error){const timeout=(error as Error).message==='TOOL_TIMEOUT';const errorCode=timeout?'TOOL_TIMEOUT':error instanceof RetrievalServiceError?error.code:error instanceof z.ZodError?'TOOL_OUTPUT_INVALID':'TOOL_FAILED';return assistantToolResultSchema.parse({request_id:requestId,name,status:timeout?'timeout':'failed',output:null,error_code:errorCode,duration_ms:Math.round(performance.now()-started),audit:{authorized:true,idempotent:true,usage_attributed:true}});}
  }
}
