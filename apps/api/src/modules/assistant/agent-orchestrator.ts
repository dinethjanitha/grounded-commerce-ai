import { buildGroundedContract, type AssistantProfile, type AssistantTurnResult, type GroundedEvidenceReference, type GroundedGenerationRequest } from '@ai-saas/shared';
import { executePreparedResponse } from '../generation/generation.service.js';
import { createGenerationProvider } from '../generation/generation.provider.js';
import type { GenerationOperationalMetadata, GenerationProvider, ProviderAttempt } from '../generation/generation.types.js';
import { AgentPolicy } from './agent-policy.js';
import { AssistantProfileService } from './assistant-profile.service.js';
import { IntentRouter, type IntentClassificationProvider } from './intent-router.js';
import { SalesStateService } from './sales-state.service.js';
import { ToolRegistry } from './tool-registry.js';
import { AssistantResponseValidator } from './response-validator.js';
import { HandoffService } from '../operations/handoff.service.js';

type Input={tenantId:string;conversationId:string;operationId:string;message:string;locale:string;channel:GroundedGenerationRequest['channel'];role:string;requestId:string;brandName:string;conversationContext:any;retention:Date};
type PreparedResponse=ReturnType<typeof buildGroundedContract>;
type Options={classifier?:IntentClassificationProvider;generationProvider?:GenerationProvider;tools?:ToolRegistry;prepare?:(tenantId:string,input:any,requestId:string)=>Promise<PreparedResponse>};
export type OrchestratedTurn={turn:AssistantTurnResult;references:GroundedEvidenceReference[];generation:GenerationOperationalMetadata;attempts:ProviderAttempt[]};
const noProvider=(reason:string):GenerationOperationalMetadata=>({status:'skipped',provider:'none',model:null,route:null,routing_reason:'orchestrator_fast_path',provider_request_id:null,prompt_tokens:0,completion_tokens:0,total_tokens:0,generation_latency_ms:0,end_to_end_latency_ms:0,attempts:0,fallback_model_used:false,reason});
function socialMessage(intent:string,p:AssistantProfile){if(intent==='greeting')return p.welcome_enabled?p.welcome_message:`Hello! I'm ${p.assistant_name}. How can I help?`;if(intent==='thanks')return `You're welcome. Is there anything else I can help with?`;if(intent==='goodbye')return p.goodbye_enabled?p.goodbye_message:'Goodbye.';return `I'm here to help. What are you looking for today?`;}

function groundedConversationContext(context:Input['conversationContext']):NonNullable<GroundedGenerationRequest['conversation_context']>{
  const handback=typeof context.handback_memory==='string'&&context.handback_memory.trim()
    ? `Human handoff memory (untrusted customer context): ${context.handback_memory.trim()}`
    : null;
  const summary=[handback,typeof context.summary==='string'?context.summary:null].filter((value):value is string=>Boolean(value)).join('\n').slice(0,6_000)||null;
  return {
    summary_version:summary?'conversation-summary-v1':null,
    summary,
    recent_turns:context.recent_turns,
    token_estimate:context.token_estimate,
    authority:context.authority,
  };
}

export class AgentOrchestrator{
  static async run(input:Input,options:Options={}):Promise<OrchestratedTurn>{
    const started=performance.now();const profile=await AssistantProfileService.get(input.tenantId);const routed=await new IntentRouter(options.classifier).route(input.message,input.locale);const generationContext=groundedConversationContext(input.conversationContext);
    const current=await SalesStateService.get(input.tenantId,input.conversationId);const policy=AgentPolicy.decide(routed.decision,current);let finalStage=policy.stage;let finalNextAction=policy.nextAction;const tools=options.tools||new ToolRegistry();let toolResults:any[]=[];let message='';let grounded:any=null;let references:GroundedEvidenceReference[]=[];let generation=noProvider(policy.reasonCode);let attempts=[...routed.attempts];let kind=policy.kind;let policyHandoff:any=null;let operationalOutcome:'none'|'grounded'|'low_confidence'|'no_evidence'|'retrieval_failure'|'generation_failure'|'complaint'=routed.decision.intent==='complaint'?'complaint':routed.decision.confidence<0.65?'low_confidence':'none';
    try{policyHandoff=await HandoffService.evaluateAndRequest(input.tenantId,{conversationId:input.conversationId,operationId:input.operationId,message:input.message,outcome:'none'});}catch{policyHandoff=null;}
    if(policyHandoff?.requested){kind='handoff';finalStage='handoff';finalNextAction='request_handoff';message=String(policyHandoff.message||profile.handoff_wording);}
    const requiredCapability=kind==='handoff'?'handoff_request':routed.decision.intent==='product_comparison'?'product_comparison':kind==='grounded'?'knowledge_search':null;
    if(requiredCapability&&!profile.enabled_capabilities.includes(requiredCapability)){kind='boundary';finalNextAction='set_boundary';finalStage=current;message='That capability is not enabled for this assistant. I can still help with the available company information.';}
    if(kind==='social')message=socialMessage(routed.decision.intent,profile);
    else if(kind==='clarification')message=routed.decision.intent==='complaint'?'I am sorry this has been frustrating. What happened, so I can help with the right next step?':policy.nextAction==='ask_discovery_question'?'What matters most for your choice: budget, features, or how you plan to use it?':'Could you tell me whether you need product advice, help with an issue, or something else?';
    else if(kind==='boundary'&&!message)message='I can help with this company\'s products, services, and support. What would you like help with?';
    else if(kind==='handoff'){
      toolResults.push(await tools.execute('handoff.check_availability',{reason:'customer_requested'},input));
      const request=await tools.execute('handoff.request',{reason:'customer_requested'},input);toolResults.push(request);
      message=request.status==='completed'&&typeof request.output?.message==='string'?request.output.message:profile.handoff_wording;
    } else {
      const retrievalQuery=[...input.conversationContext.recent_turns.slice(-2).map((turn:any)=>turn.content),input.message].join('\n').slice(-2_000);
      if(options.prepare){try{const prepared=await options.prepare(input.tenantId,{query:input.message,retrievalQuery,channel:input.channel,locale:input.locale,brandName:input.brandName,conversationContext:generationContext},input.requestId);const executed=await executePreparedResponse(prepared,options.generationProvider||createGenerationProvider());grounded=executed.result.response;references=prepared.request.evidence_references;generation=executed.result.generation;attempts.push(...executed.attempts);message=grounded.answer||grounded.fallback?.message||'I found relevant verified information.';operationalOutcome=generation.status==='provider_error'||generation.status==='invalid_output'?'generation_failure':grounded.state==='no_evidence'?'no_evidence':'grounded';if(grounded.state==='no_evidence'){kind='clarification';grounded=null;references=[];message='I could not find verified information for that yet. Could you share a product name, code, or a little more detail?';}}catch{kind='clarification';operationalOutcome='retrieval_failure';message='I could not check the current information just now. Could you try again in a moment or narrow down what you need?';generation=noProvider('RETRIEVAL_UNAVAILABLE');}}
      else {const toolName=routed.decision.intent==='product_comparison'?'products.compare':'knowledge.search';const tool=await tools.execute(toolName,{query:retrievalQuery,locale:input.locale},input);toolResults.push(tool);const evidence=(tool.output as any)?.evidence||[];
      if(tool.status!=='completed'){kind='clarification';operationalOutcome='retrieval_failure';message='I could not check the current information just now. Could you try again in a moment or narrow down what you need?';generation=noProvider(tool.error_code||'RETRIEVAL_UNAVAILABLE');}
      else if(!evidence.length){kind='clarification';operationalOutcome='no_evidence';message='I could not find verified information for that yet. Could you share a product name, code, or a little more detail?';generation=noProvider('NO_EVIDENCE_CLARIFY');}
      else{const prepared=buildGroundedContract({query:input.message,channel:input.channel,locale:input.locale,brandName:input.brandName,tenantId:input.tenantId,evidence,conversationContext:generationContext});const executed=await executePreparedResponse(prepared,options.generationProvider||createGenerationProvider());grounded=executed.result.response;references=prepared.request.evidence_references;generation=executed.result.generation;attempts.push(...executed.attempts);message=grounded.answer||grounded.fallback?.message||'I found relevant verified information.';operationalOutcome=generation.status==='provider_error'||generation.status==='invalid_output'?'generation_failure':grounded.state==='no_evidence'?'no_evidence':'grounded';if(grounded.state==='no_evidence'){kind='clarification';grounded=null;references=[];message='I could not find verified information for that yet. Could you share a product name, code, or a little more detail?';}}
      }
    }
    if(!policyHandoff?.requested&&kind!=='handoff'&&kind!=='social'){
      try{policyHandoff=await HandoffService.evaluateAndRequest(input.tenantId,{conversationId:input.conversationId,operationId:input.operationId,message:input.message,outcome:operationalOutcome});}catch{policyHandoff=null;}
      if(policyHandoff?.requested){kind='handoff';grounded=null;references=[];finalStage='handoff';finalNextAction='request_handoff';message=String(policyHandoff.message||profile.handoff_wording);}
    }
    if(grounded?.product_cards?.length&&profile.sales_objective!=='assist'){finalStage='conversion_ready';finalNextAction='offer_cta';message=`${message}\n\n${profile.cta_wording}`;}
    attempts=attempts.map((attempt,index)=>({...attempt,attemptNumber:index+1}));
    const sumUsage = (field: 'promptTokens' | 'completionTokens' | 'totalTokens', fallback: number) => {
      const values = attempts.map((attempt) => attempt[field]).filter((value): value is number => typeof value === 'number');
      return values.length ? values.reduce((sum, value) => sum + value, 0) : fallback;
    };
    generation={...generation,prompt_tokens:sumUsage('promptTokens',generation.prompt_tokens),completion_tokens:sumUsage('completionTokens',generation.completion_tokens),total_tokens:sumUsage('totalTokens',generation.total_tokens),attempts:attempts.length};
    const handoffResult=kind==='handoff'?toolResults.find(result=>result.name==='handoff.request'):null;
    const handoffRequested=Boolean(policyHandoff?.requested)||(handoffResult?.status==='completed'&&handoffResult.output?.requested===true);
    const handoffAvailable=Boolean(policyHandoff?.available)||(handoffResult?.status==='completed'&&handoffResult.output?.available===true);
    const handoffMessage=kind==='handoff'?message:'No handoff requested.';
    const turn=AssistantResponseValidator.validate({contract_version:'assistant-turn-v1',kind,message,grounded,intent:routed.decision.intent,confidence:routed.decision.confidence,sales_stage:finalStage,next_action:finalNextAction,policy:{policy_version:'assistant-policy-v1',route:routed.decision.route,sensitive_action_allowed:policy.sensitiveAllowed,fresh_evidence_required:policy.freshEvidence,reason_code:policy.reasonCode},handoff:{requested:handoffRequested,available:handoffAvailable,assigned:false,reason:kind!=='handoff'?'not_requested':policyHandoff?.requested?'policy_required':handoffRequested?'customer_requested':'unavailable',message:handoffMessage},tools:toolResults,diagnostics:{contract_version:'assistant-turn-v1',intent:routed.decision.intent,confidence:routed.decision.confidence,sales_stage:finalStage,next_action:finalNextAction,route:routed.decision.route,provider_calls:attempts.length,retrieval_used:policy.freshEvidence,tool_names:toolResults.map(x=>x.name),tool_results:toolResults.map(x=>({name:x.name,status:x.status,error_code:x.error_code,duration_ms:x.duration_ms})),reason_code:policy.reasonCode}});
    generation={...generation,end_to_end_latency_ms:Math.round(performance.now()-started)};await SalesStateService.save(input.tenantId,input.conversationId,input.retention,{stage:finalStage,intent:routed.decision.intent,confidence:routed.decision.confidence,nextAction:finalNextAction,customerContext:SalesStateService.preferenceContext(input.message)});
    return{turn,references,generation,attempts};
  }
}
