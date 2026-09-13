import { agentSafeDiagnosticsV1Schema, type AgentSafeDiagnosticsV1, type AgentRuntimeMode } from '@ai-saas/shared';

export function buildSafeAgentDiagnostics(input: Omit<AgentSafeDiagnosticsV1, 'contract_version'>): AgentSafeDiagnosticsV1 {
  return agentSafeDiagnosticsV1Schema.parse({ contract_version: 'agent-runtime-v1', ...input });
}

export function emptyAgentDiagnostics(runId: string, mode: AgentRuntimeMode): AgentSafeDiagnosticsV1 {
  return buildSafeAgentDiagnostics({ run_id: runId, mode, outcome: 'failed', decision_action: null, tool_iterations: 0, provider_calls: 0, tool_calls: 0, verification_status: null, reason_code: 'AGENT_RUNTIME_NOT_STARTED' });
}
