import crypto from 'node:crypto';
import { z } from 'zod';
import {
  flowAssignAgentInputSchema, flowAvailabilityOutputSchema, flowCheckAvailabilityInputSchema, flowHumanTakeoverInputSchema,
  flowMutationOutputSchema, flowOperationNameSchema, flowOperationResultSchema, flowRequestInputSchema, flowRequestOutputSchema,
  flowReturnToAiInputSchema, flowRouteInputSchema, flowWaitInQueueInputSchema, flowWaitOutputSchema, type FlowOperationName,
  type FlowOperationResult,
  withTenantContext,
} from '@ai-saas/shared';
import { HandoffService } from '../operations/handoff.service.js';
import { InboxService } from '../operations/inbox.service.js';
import { RoutingService } from '../operations/routing.service.js';
import { SupervisorConversationService } from '../operations/supervisor.service.js';
import { TakeoverStateMachineService } from '../operations/takeover-state-machine.service.js';

type Context={tenantId:string;userId:string;role:'owner'|'admin'|'agent'|'viewer';requestId:string;signal?:AbortSignal};
type Entry={input:z.ZodTypeAny;output:z.ZodTypeAny;roles:string[];timeoutMs:number;execute:(input:any,ctx:Context)=>Promise<unknown>};
const safeError=(status:number)=>status===403?'NOT_AUTHORIZED':status===404?'NOT_FOUND':status===409?'CONFLICT':'FAILED' as const;
const withTimeout=async<T>(promise:Promise<T>,ms:number,signal?:AbortSignal)=>{if(signal?.aborted)throw Object.assign(new Error('CANCELLED'),{code:'CANCELLED'});let timer:NodeJS.Timeout;return Promise.race([promise,new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error('TIMEOUT'),{code:'TIMEOUT'})),ms);timer.unref();}),new Promise<T>((_,reject)=>signal?.addEventListener('abort',()=>reject(Object.assign(new Error('CANCELLED'),{code:'CANCELLED'})),{once:true}))]).finally(()=>clearTimeout(timer!));};
const actor=(ctx:Context)=>({userId:ctx.userId,role:ctx.role,requestId:ctx.requestId});

export class FlowOperationRegistry {
  private static readonly entries:Record<FlowOperationName,Entry>={
    'handoff.check_availability':{input:flowCheckAvailabilityInputSchema,output:flowAvailabilityOutputSchema,roles:['owner','admin','agent'],timeoutMs:2000,execute:async(input,ctx)=>{await InboxService.authorize(ctx.tenantId,input.conversation_id,actor(ctx));return withTenantContext(ctx.tenantId,async(sql:any)=>{const[c]=await sql`SELECT id,channel,locale FROM conversations WHERE tenant_id=${ctx.tenantId} AND id=${input.conversation_id}`;if(!c)throw Object.assign(new Error('NOT_FOUND'),{statusCode:404});const policy=await HandoffService.getPolicy(ctx.tenantId);const queueId=await HandoffService.chooseQueue(ctx.tenantId,c,policy);const availability=await HandoffService.availability(ctx.tenantId,c.id,queueId);return{available:availability.available,eligible_agent_count:availability.eligible_agent_count,queue_id:queueId};});}},
    'handoff.request':{input:flowRequestInputSchema,output:flowRequestOutputSchema,roles:['owner','admin','agent'],timeoutMs:3000,execute:async(input,ctx)=>{await InboxService.authorize(ctx.tenantId,input.conversation_id,actor(ctx));const out:any=await HandoffService.request(ctx.tenantId,{conversationId:input.conversation_id,operationId:input.operation_id,triggerType:input.trigger==='manual'?'manual':input.trigger,reasonCode:input.trigger==='complaint'?'COMPLAINT_ESCALATION':input.trigger==='sensitive_action'?'SENSITIVE_ACTION':input.trigger==='explicit_request'?'CUSTOMER_REQUESTED_HANDOFF':'MANUAL_STAFF_REQUEST',actor:{type:'tenant_user',id:ctx.userId}});return{requested:Boolean(out.requested),request_id:out.request_id||null,queue_id:out.queue_id||null,status:out.status||null,customer_safe_message:String(out.message||'Handoff request recorded.')};}},
    'handoff.route_to_queue':{input:flowRouteInputSchema,output:flowMutationOutputSchema,roles:['owner','admin'],timeoutMs:5000,execute:async(input,ctx)=>{await InboxService.authorize(ctx.tenantId,input.conversation_id,actor(ctx));return RoutingService.routeConversation(ctx.tenantId,input.conversation_id);}},
    'handoff.assign_agent':{input:flowAssignAgentInputSchema,output:flowMutationOutputSchema,roles:['owner','admin'],timeoutMs:5000,execute:async(input,ctx)=>SupervisorConversationService.act(ctx.tenantId,input.conversation_id,actor(ctx),{operation_id:input.operation_id,action:'assign',reason_code:'OPERATIONAL_RECOVERY',audit_reason:input.audit_reason,target_agent_profile_id:input.target_agent_profile_id})},
    'handoff.wait_in_queue':{input:flowWaitInQueueInputSchema,output:flowWaitOutputSchema,roles:['owner','admin','agent','viewer'],timeoutMs:2000,execute:async(input,ctx)=>{await InboxService.authorize(ctx.tenantId,input.conversation_id,actor(ctx));return withTenantContext(ctx.tenantId,async(sql:any)=>{const[c]=await sql`SELECT c.id,c.queue_id,h.id request_id,h.status FROM conversations c LEFT JOIN handoff_requests h ON h.tenant_id=c.tenant_id AND h.conversation_id=c.id AND h.status IN ('requested','queued','assigned') WHERE c.tenant_id=${ctx.tenantId} AND c.id=${input.conversation_id}`;if(!c)throw Object.assign(new Error('NOT_FOUND'),{statusCode:404});return{conversation_id:c.id,request_id:c.request_id||null,queue_id:c.queue_id||null,state:c.status||'not_requested',position:null,non_blocking:true};});}},
    'handoff.human_takeover':{input:flowHumanTakeoverInputSchema,output:flowMutationOutputSchema,roles:['agent'],timeoutMs:5000,execute:async(input,ctx)=>TakeoverStateMachineService.accept(ctx.tenantId,input.assignment_id,actor(ctx),{operation_id:input.operation_id})},
    'handoff.return_to_ai':{input:flowReturnToAiInputSchema,output:flowMutationOutputSchema,roles:['owner','admin','agent'],timeoutMs:5000,execute:async(input,ctx)=>{await InboxService.authorize(ctx.tenantId,input.conversation_id,actor(ctx),true);return ctx.role==='agent'?TakeoverStateMachineService.returnToAi(ctx.tenantId,input.conversation_id,actor(ctx),{operation_id:input.operation_id,summary:input.summary}):SupervisorConversationService.act(ctx.tenantId,input.conversation_id,actor(ctx),{operation_id:input.operation_id,action:'force_return_to_ai',reason_code:'OPERATIONAL_RECOVERY',audit_reason:input.audit_reason||'Flow operation return to AI'});}},
  };

  static async execute(name:unknown,input:unknown,ctx:Context,version=1):Promise<FlowOperationResult>{
    const operationId=typeof (input as any)?.operation_id==='string'?(input as any).operation_id:crypto.randomUUID();
    const parsedName=flowOperationNameSchema.safeParse(name);const audit={operation_id:operationId,request_id:ctx.requestId,actor_user_id:ctx.userId,actor_role:ctx.role,authorized:false,idempotent:true,retention:'conversation' as const};
    if(!parsedName.success)return flowOperationResultSchema.parse({name:null,version:1,status:'failed',output:null,error_code:'UNKNOWN_OPERATION',audit});
    if(version!==1)return flowOperationResultSchema.parse({name:parsedName.data,version:1,status:'failed',output:null,error_code:'VERSION_MISMATCH',audit});
    const operationName=parsedName.data as FlowOperationName;const entry=this.entries[operationName];if(!entry)return flowOperationResultSchema.parse({name:operationName,version:1,status:'failed',output:null,error_code:'UNKNOWN_OPERATION',audit});
    if(!entry.roles.includes(ctx.role))return flowOperationResultSchema.parse({name:operationName,version:1,status:'denied',output:null,error_code:'NOT_AUTHORIZED',audit});
    try{const valid=entry.input.parse(input);if(ctx.signal?.aborted)throw Object.assign(new Error('CANCELLED'),{code:'CANCELLED'});const output=entry.output.parse(await withTimeout(entry.execute(valid,ctx),entry.timeoutMs,ctx.signal));return flowOperationResultSchema.parse({name:operationName,version:1,status:'completed',output,error_code:null,audit:{...audit,authorized:true}});}catch(error){const code=(error as any)?.code;const errorCode=error instanceof z.ZodError?'VALIDATION_FAILED':code==='TIMEOUT'?'TIMEOUT':code==='CANCELLED'?'CANCELLED':safeError((error as any)?.statusCode||500);return flowOperationResultSchema.parse({name:operationName,version:1,status:code==='TIMEOUT'?'timeout':code==='CANCELLED'?'cancelled':'failed',output:null,error_code:errorCode,audit:{...audit,authorized:true}});}
  }
}
