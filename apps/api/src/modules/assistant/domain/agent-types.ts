import type { AgentOrchestratorInput, AgentOrchestratorOptions, OrchestratedTurn } from '../agent-orchestrator.js';
import type { AgentDecision, AgentRunState, AgentRuntimeMode, AgentToolDefinition, AgentToolResultV1 } from '@ai-saas/shared';

export type AgentRuntimeInput = AgentOrchestratorInput;
export type AgentRuntimeOptions = AgentOrchestratorOptions;
export type AgentRuntimeResult = OrchestratedTurn;

export type AgentExecutionContext = {
  tenantId: string;
  conversationId: string;
  operationId: string;
  requestId: string;
  channel: AgentOrchestratorInput['channel'];
  role: string;
  mode: AgentRuntimeMode;
  conversationState: string;
};

export type AgentToolAuthorization = {
  allowed: boolean;
  reasonCode: string;
  definition: AgentToolDefinition;
};

export type AgentExecutionSnapshot = {
  state: AgentRunState;
  decision: AgentDecision | null;
  toolResults: AgentToolResultV1[];
};
