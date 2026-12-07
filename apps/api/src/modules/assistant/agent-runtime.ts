import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import {
  agentPlanSchema,
  agentVerificationSchema,
  type AgentPlan,
  type AgentVerification,
  type SalesStage,
} from '@ai-saas/shared';
import { z } from 'zod';
import type { AgentOrchestratorInput, AgentOrchestratorOptions, OrchestratedTurn } from './agent-orchestrator.js';
import { AgentOrchestrator, resolveConversationDecision } from './agent-orchestrator.js';
import { AgentPolicy } from './agent-policy.js';
import { IntentRouter, type IntentRoutingResult } from './intent-router.js';
import { SalesStateService, type AgentCustomerContext } from './sales-state.service.js';
import { diagnosticLog } from '../../utils/diagnostic-log.js';
import { AssistantBehaviorService } from './assistant-behavior.service.js';

const uuid = z.string().uuid();

type RuntimeState = {
  input: AgentOrchestratorInput;
  options: AgentOrchestratorOptions;
  customerContext: AgentCustomerContext | null;
  behavior: Awaited<ReturnType<typeof AssistantBehaviorService.get>> | null;
  stage: SalesStage | null;
  routing: IntentRoutingResult | null;
  plan: AgentPlan | null;
  result: OrchestratedTurn | null;
  verification: AgentVerification | null;
};

const RuntimeState = Annotation.Root({
  input: Annotation<AgentOrchestratorInput>(),
  options: Annotation<AgentOrchestratorOptions>(),
  customerContext: Annotation<AgentCustomerContext | null>(),
  behavior: Annotation<Awaited<ReturnType<typeof AssistantBehaviorService.get>> | null>(),
  stage: Annotation<SalesStage | null>(),
  routing: Annotation<IntentRoutingResult | null>(),
  plan: Annotation<AgentPlan | null>(),
  result: Annotation<OrchestratedTurn | null>(),
  verification: Annotation<AgentVerification | null>(),
});

function validateInput(input: AgentOrchestratorInput) {
  try {
    uuid.parse(input.tenantId);
    uuid.parse(input.conversationId);
    uuid.parse(input.operationId);
    if (!input.message.trim() || input.message.length > 12_000) throw new Error('AGENT_INPUT_INVALID');
    if (!input.requestId.trim() || input.requestId.length > 200) throw new Error('AGENT_REQUEST_INVALID');
    if (!(input.retention instanceof Date) || Number.isNaN(input.retention.getTime())) throw new Error('AGENT_RETENTION_INVALID');
  } catch {
    throw new Error('AGENT_INPUT_INVALID');
  }
}

export function buildAgentPlan(routing: IntentRoutingResult, stage: SalesStage): AgentPlan {
  const decision = routing.decision;
  const policy = AgentPolicy.decide(decision, stage);
  const action: AgentPlan['action'] = policy.kind === 'social'
    ? 'respond_socially'
    : policy.kind === 'grounded' && decision.intent === 'product_comparison'
      ? 'compare_products'
      : policy.kind === 'grounded' && decision.lookup_mode === 'collection'
        ? 'search_catalog'
      : policy.kind === 'grounded'
        ? 'retrieve_knowledge'
        : policy.kind === 'handoff'
          ? 'request_handoff'
          : policy.kind === 'action' && decision.intent === 'cancel_handoff'
            ? 'cancel_handoff'
            : policy.kind === 'boundary'
              ? 'set_boundary'
              : 'clarify';
  const toolName: AgentPlan['tool_name'] = action === 'search_catalog'
    ? 'catalog.search'
    : action === 'retrieve_knowledge'
    ? 'knowledge.search'
    : action === 'compare_products'
      ? 'products.compare'
      : action === 'request_handoff'
        ? 'handoff.request'
        : null;
  return agentPlanSchema.parse({
    action,
    intent: decision.intent,
    confidence: decision.confidence,
    reason_code: policy.reasonCode,
    tool_name: toolName,
    query: action === 'retrieve_knowledge' || action === 'compare_products' || action === 'search_catalog'
      ? (decision.canonical_query || null)
      : null,
    product_mentions: decision.product_mentions,
    entity_type: decision.entity_type,
    lookup_mode: decision.lookup_mode,
    conversation_goal: decision.conversation_goal,
    requested_information: decision.requested_information,
    missing_information: decision.missing_information,
    recommended_action: decision.recommended_action,
    language_style: decision.language_style,
  });
}

export function verifyAgentTurn(result: OrchestratedTurn): AgentVerification {
  if (result.turn.kind !== 'grounded') {
    return agentVerificationSchema.parse({ status: 'not_applicable', reason_code: 'NON_GROUNDED_TURN', evidence_count: result.references.length });
  }
  const citations = result.turn.grounded?.citations || [];
  const referenceIds = new Set(result.references.map((reference) => reference.reference_id));
  const citationsValid = citations.length > 0 && citations.every((citation) => referenceIds.has(citation.reference_id));
  if (!result.turn.grounded || result.references.length === 0 || !citationsValid) {
    throw new Error('AGENT_GROUNDED_VERIFICATION_FAILED');
  }
  return agentVerificationSchema.parse({ status: 'verified', reason_code: 'GROUNDED_REFERENCES_VERIFIED', evidence_count: result.references.length });
}

const graph = new StateGraph(RuntimeState)
  .addNode('validate_context', async (state: RuntimeState) => {
    validateInput(state.input);
    return {};
  })
  .addNode('load_context', async (state: RuntimeState) => {
    const [customerContext, stage, behavior] = await Promise.all([
      SalesStateService.getContext(state.input.tenantId, state.input.conversationId),
      SalesStateService.get(state.input.tenantId, state.input.conversationId),
      AssistantBehaviorService.get(state.input.tenantId),
    ]);
    return { customerContext, stage, behavior };
  })
  .addNode('semantic_understanding', async (state: RuntimeState) => {
    const customerContext = state.customerContext || { authority: 'customer_context_only' as const };
    const conversationContext = state.input.conversationContext || {};
    const rawRouting = await new IntentRouter(state.options.classifier).route(state.input.message, state.input.locale, {
      summary: typeof conversationContext.summary === 'string' ? conversationContext.summary : null,
      recent_turns: Array.isArray(conversationContext.recent_turns) ? conversationContext.recent_turns.slice(-6) : [],
      customer_name: customerContext.customer_name || null,
      verified_active_product: customerContext.active_product || null,
      last_request: customerContext.request_focus || null,
      pending_alternative: customerContext.pending_alternative || null,
      previous_semantic_state: customerContext.semantic_state || null,
      tenant_behavior_policy: state.behavior,
    });
    const routing = { ...rawRouting, decision: resolveConversationDecision(state.input.message, rawRouting.decision, customerContext) };
    diagnosticLog('agent_semantic_route',{tenant_id:state.input.tenantId,conversation_id:state.input.conversationId,operation_id:state.input.operationId,request_id:state.input.requestId,intent:routing.decision.intent,speech_act:routing.decision.speech_act,conversation_goal:routing.decision.conversation_goal,recommended_action:routing.decision.recommended_action,missing_information_count:routing.decision.missing_information.length,has_casual_reply:Boolean(routing.decision.casual_reply),confidence:routing.decision.confidence,route:routing.decision.route,reason_code:routing.decision.reason_code,answer_type:routing.decision.answer_type,scope:routing.decision.scope,classifier_attempts:routing.attempts.length});
    return { routing };
  })
  .addNode('plan_action', async (state: RuntimeState) => {
    if (!state.routing || !state.stage) throw new Error('AGENT_PLAN_CONTEXT_MISSING');
    const plan=buildAgentPlan(state.routing,state.stage);
    diagnosticLog('agent_action_plan',{tenant_id:state.input.tenantId,conversation_id:state.input.conversationId,operation_id:state.input.operationId,request_id:state.input.requestId,action:plan.action,intent:plan.intent,tool_name:plan.tool_name,reason_code:plan.reason_code,conversation_goal:plan.conversation_goal,recommended_action:plan.recommended_action,missing_information_count:plan.missing_information.length,product_mention_count:plan.product_mentions.length});
    return { plan };
  })
   .addNode('execute_turn', async (state: RuntimeState) => {
     if (!state.routing) throw new Error('AGENT_ROUTING_MISSING');
     // Preserve the original query for catalog searches.
     let routed = state.routing;
     if (state.plan && state.plan.action === 'search_catalog' && state.plan.query) {
       routed = {
         ...state.routing,
         decision: {
           ...state.routing.decision,
           canonical_query: state.plan.query,
         },
       } as any;
     }
     return { result: await AgentOrchestrator.runLegacy(state.input, { ...state.options, routed }) };
   })
  .addNode('verify_turn', async (state: RuntimeState) => {
    if (!state.result) throw new Error('AGENT_RESULT_MISSING');
    const verification=verifyAgentTurn(state.result);
    diagnosticLog('agent_turn_verified',{tenant_id:state.input.tenantId,conversation_id:state.input.conversationId,operation_id:state.input.operationId,request_id:state.input.requestId,status:verification.status,reason_code:verification.reason_code,evidence_count:verification.evidence_count});
    return { verification };
  })
  .addNode('complete', async (state: RuntimeState) => {
    if (!state.result || !state.plan || !state.verification) throw new Error('AGENT_RUNTIME_INCOMPLETE');
    if (state.verification.status === 'rejected') throw new Error('AGENT_VERIFICATION_REJECTED');
    return {};
  })
  .addEdge(START, 'validate_context')
  .addEdge('validate_context', 'load_context')
  .addEdge('load_context', 'semantic_understanding')
  .addEdge('semantic_understanding', 'plan_action')
  .addEdge('plan_action', 'execute_turn')
  .addEdge('execute_turn', 'verify_turn')
  .addEdge('verify_turn', 'complete')
  .addEdge('complete', END)
  .compile();

export async function runLangGraphAgent(input: AgentOrchestratorInput, options: AgentOrchestratorOptions = {}): Promise<OrchestratedTurn> {
  const state = await graph.invoke({
    input,
    options,
    customerContext: null,
    behavior: null,
    stage: null,
    routing: null,
    plan: null,
    result: null,
    verification: null,
  }, { recursionLimit: 12 });
  if (!state.result || !state.verification || state.verification.status === 'rejected') throw new Error('AGENT_RUNTIME_INCOMPLETE');
  return state.result;
}
