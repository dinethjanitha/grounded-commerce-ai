import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import {
  agentDecisionSchema,
  agentObservationSchema,
  agentResponseDraftSchema,
  agentToolResultV1Schema,
  agentToolRequestV1Schema,
  agentVerificationResultSchema,
  type AgentContextEnvelope,
  type AgentDecision,
  type AgentObservation,
  type AgentResponseDraft,
  type AgentRuntimeMode,
  type AgentToolResultV1,
  type AgentVerificationResult,
} from '@ai-saas/shared';
import type { AgentExecutionContext } from '../../domain/agent-types.js';
import { AgentRuntimeError } from '../../domain/agent-errors.js';

export type BoundedAgentGraphInput = {
  runId: string;
  mode: AgentRuntimeMode;
  execution: AgentExecutionContext;
  context: AgentContextEnvelope;
  maxToolIterations?: number;
};

export type BoundedAgentGraphDependencies = {
  decide: (state: BoundedAgentGraphState) => Promise<AgentDecision>;
  authorize: (request: NonNullable<AgentDecision['tool_request']>, state: BoundedAgentGraphState) => Promise<{ allowed: boolean; reasonCode: string }>;
  execute: (request: NonNullable<AgentDecision['tool_request']>, state: BoundedAgentGraphState) => Promise<AgentToolResultV1>;
  observe?: (result: AgentToolResultV1, state: BoundedAgentGraphState) => Promise<'decide' | 'compose'>;
  compose: (state: BoundedAgentGraphState) => Promise<AgentResponseDraft>;
  verify: (draft: AgentResponseDraft, state: BoundedAgentGraphState) => Promise<AgentVerificationResult>;
};

export type BoundedAgentGraphState = {
  runId: string;
  mode: AgentRuntimeMode;
  execution: AgentExecutionContext;
  context: AgentContextEnvelope;
  maxToolIterations: number;
  stepNumber: number;
  toolIterations: number;
  decision: AgentDecision | null;
  authorization: { allowed: boolean; reasonCode: string } | null;
  toolResults: AgentToolResultV1[];
  observations: AgentObservation[];
  draft: AgentResponseDraft | null;
  verification: AgentVerificationResult | null;
  terminalReason: string | null;
};

const State = Annotation.Root({
  runId: Annotation<string>(), mode: Annotation<AgentRuntimeMode>(), execution: Annotation<AgentExecutionContext>(), context: Annotation<AgentContextEnvelope>(),
  maxToolIterations: Annotation<number>(), stepNumber: Annotation<number>(), toolIterations: Annotation<number>(),
  decision: Annotation<AgentDecision | null>(), authorization: Annotation<{ allowed: boolean; reasonCode: string } | null>(),
  toolResults: Annotation<AgentToolResultV1[]>({ reducer: (left, right) => left.concat(right), default: () => [] }),
  observations: Annotation<AgentObservation[]>({ reducer: (left, right) => left.concat(right), default: () => [] }),
  draft: Annotation<AgentResponseDraft | null>(), verification: Annotation<AgentVerificationResult | null>(), terminalReason: Annotation<string | null>(),
});

function increment(state: BoundedAgentGraphState) {
  if (state.stepNumber >= 20) throw new AgentRuntimeError('AGENT_STEP_LIMIT', 429, false);
  return state.stepNumber + 1;
}

export function createBoundedAgentGraph(dependencies: BoundedAgentGraphDependencies) {
  const graph = new StateGraph(State)
    .addNode('decide', async (state: BoundedAgentGraphState) => {
      const decision = agentDecisionSchema.parse(await dependencies.decide(state));
      if (decision.action === 'use_tool' && state.toolIterations >= state.maxToolIterations) {
        return { decision, stepNumber: increment(state), terminalReason: 'AGENT_TOOL_ITERATION_LIMIT' };
      }
      return { decision, stepNumber: increment(state), authorization: null, terminalReason: null };
    })
    .addNode('authorize', async (state: BoundedAgentGraphState) => {
      if (!state.decision?.tool_request) throw new AgentRuntimeError('AGENT_TOOL_REQUEST_MISSING', 500, false);
      const authorization = await dependencies.authorize(state.decision.tool_request, state);
      return { authorization, stepNumber: increment(state) };
    })
    .addNode('execute_tool', async (state: BoundedAgentGraphState) => {
      if (!state.decision?.tool_request || !state.authorization?.allowed) throw new AgentRuntimeError('AGENT_TOOL_NOT_AUTHORIZED', 403, false);
      const result = agentToolResultV1Schema.parse(await dependencies.execute(state.decision.tool_request, state));
      return { toolResults: [result], toolIterations: state.toolIterations + 1, stepNumber: increment(state) };
    })
    .addNode('observe', async (state: BoundedAgentGraphState) => {
      const result = state.toolResults.at(-1);
      if (!result) throw new AgentRuntimeError('AGENT_TOOL_RESULT_MISSING', 500, false);
      const next = dependencies.observe ? await dependencies.observe(result, state) : 'compose';
      const observation = agentObservationSchema.parse({ contract_version: 'agent-runtime-v1', tool_results: [result], continue_reason: next === 'decide' ? 'TOOL_RESULT_REQUIRES_NEXT_STEP' : 'TOOL_RESULT_READY_FOR_COMPOSITION', next_action: next === 'decide' ? 'use_tool' : 'respond' });
      return { observations: [observation], stepNumber: increment(state), terminalReason: next === 'decide' && state.toolIterations >= state.maxToolIterations ? 'AGENT_TOOL_ITERATION_LIMIT' : null };
    })
    .addNode('compose', async (state: BoundedAgentGraphState) => ({ draft: agentResponseDraftSchema.parse(await dependencies.compose(state)), stepNumber: increment(state) }))
    .addNode('verify', async (state: BoundedAgentGraphState) => {
      if (!state.draft) throw new AgentRuntimeError('AGENT_RESPONSE_DRAFT_MISSING', 500, false);
      return { verification: agentVerificationResultSchema.parse(await dependencies.verify(state.draft, state)), stepNumber: increment(state) };
    })
    .addEdge(START, 'decide')
    .addConditionalEdges('decide', (state: BoundedAgentGraphState) => state.decision?.action === 'use_tool' && !state.terminalReason ? 'authorize' : 'compose', { authorize: 'authorize', compose: 'compose' })
    .addConditionalEdges('authorize', (state: BoundedAgentGraphState) => state.authorization?.allowed ? 'execute_tool' : 'compose', { execute_tool: 'execute_tool', compose: 'compose' })
    .addEdge('execute_tool', 'observe')
    .addConditionalEdges('observe', (state: BoundedAgentGraphState) => state.terminalReason ? 'compose' : state.observations.at(-1)?.next_action === 'use_tool' ? 'decide' : 'compose', { decide: 'decide', compose: 'compose' })
    .addEdge('compose', 'verify')
    .addEdge('verify', END)
    .compile();
  return graph;
}

export async function runBoundedAgentGraph(input: BoundedAgentGraphInput, dependencies: BoundedAgentGraphDependencies) {
  const maxToolIterations = Math.max(1, Math.min(3, input.maxToolIterations ?? 2));
  return createBoundedAgentGraph(dependencies).invoke({
    runId: input.runId, mode: input.mode, execution: input.execution, context: input.context,
    maxToolIterations, stepNumber: 0, toolIterations: 0, decision: null, authorization: null,
    toolResults: [], observations: [], draft: null, verification: null, terminalReason: null,
  }, { recursionLimit: 24 });
}
