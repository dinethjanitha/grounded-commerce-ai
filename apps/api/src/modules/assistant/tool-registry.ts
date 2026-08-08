import crypto from 'node:crypto';
import { assistantToolResultSchema, type AssistantToolResult } from '@ai-saas/shared';
import { z } from 'zod';
import { RetrievalService } from '../retrieval/retrieval.service.js';

type Context={tenantId:string;operationId:string;requestId:string;role:string};
type Tool<I,O>={name:'knowledge.search'|'products.compare'|'handoff.check_availability'|'handoff.request';input:z.ZodType<I>;output:z.ZodType<O>;roles:string[];timeoutMs:number;execute:(input:I,context:Context)=>Promise<O>};
const searchInput=z.object({query:z.string().trim().min(1).max(2000),locale:z.string().max(10)}).strict();
const searchOutput=z.object({evidence:z.array(z.unknown()).max(3)}).strict();
const handoffInput=z.object({reason:z.enum(['customer_requested','policy_required'])}).strict();
const handoffOutput=z.object({available:z.boolean(),requested:z.boolean(),assigned:z.literal(false)}).strict();

export class ToolRegistry{
  private readonly tools=new Map<string,Tool<any,any>>();
  constructor(){
    this.register({name:'knowledge.search',input:searchInput,output:searchOutput,roles:['owner','admin','agent'],timeoutMs:15_000,execute:async(input,ctx)=>{const result:any=await RetrievalService.search(ctx.tenantId,{query:input.query,limit:3,exact_match:true,strategy:'reranked'},ctx.requestId);return{evidence:result.results||[]};}});
    this.register({name:'products.compare',input:searchInput,output:searchOutput,roles:['owner','admin','agent'],timeoutMs:15_000,execute:async(input,ctx)=>{const result:any=await RetrievalService.search(ctx.tenantId,{query:input.query,limit:3,filters:{knowledge_kind:'product'},exact_match:true,strategy:'reranked'},ctx.requestId);return{evidence:result.results||[]};}});
    this.register({name:'handoff.check_availability',input:handoffInput,output:handoffOutput,roles:['owner','admin','agent'],timeoutMs:1_000,execute:async()=>({available:false,requested:false,assigned:false})});
    this.register({name:'handoff.request',input:handoffInput,output:handoffOutput,roles:['owner','admin','agent'],timeoutMs:1_000,execute:async()=>({available:false,requested:true,assigned:false})});
  }
  register<I,O>(tool:Tool<I,O>){this.tools.set(tool.name,tool);}
  async execute(name:Tool<any,any>['name'],input:unknown,context:Context):Promise<AssistantToolResult>{
    const started=performance.now();const requestId=crypto.randomUUID();const tool=this.tools.get(name);
    if(!tool||!tool.roles.includes(context.role))return assistantToolResultSchema.parse({request_id:requestId,name,status:'denied',output:null,error_code:'TOOL_NOT_AUTHORIZED',duration_ms:Math.round(performance.now()-started),audit:{authorized:false,idempotent:true,usage_attributed:true}});
    try{const parsed=tool.input.parse(input);const output=await Promise.race([tool.execute(parsed,context),new Promise((_,reject)=>setTimeout(()=>reject(new Error('TOOL_TIMEOUT')),tool.timeoutMs))]);return assistantToolResultSchema.parse({request_id:requestId,name,status:'completed',output:tool.output.parse(output),error_code:null,duration_ms:Math.round(performance.now()-started),audit:{authorized:true,idempotent:true,usage_attributed:true}});}catch(error){const timeout=(error as Error).message==='TOOL_TIMEOUT';return assistantToolResultSchema.parse({request_id:requestId,name,status:timeout?'timeout':'failed',output:null,error_code:timeout?'TOOL_TIMEOUT':'TOOL_FAILED',duration_ms:Math.round(performance.now()-started),audit:{authorized:true,idempotent:true,usage_attributed:true}});}
  }
}
