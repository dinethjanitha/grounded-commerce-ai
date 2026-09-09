import { agentCostSummarySchema, agentStepTelemetrySchema, type AgentCostSummary, type AgentRuntimeMode, type AgentStepTelemetry } from '@ai-saas/shared';

export type AgentRunTelemetryInput = {
  runId: string;
  tenantId: string;
  conversationId: string;
  operationId: string;
  requestId: string;
  mode: AgentRuntimeMode;
};

/** Bounded per-run collector. Persistence is intentionally delegated to the existing usage ledger. */
export class AgentRunTelemetry {
  private readonly steps: AgentStepTelemetry[] = [];
  constructor(private readonly run: AgentRunTelemetryInput, private readonly maxSteps = 20) {}

  record(step: Omit<AgentStepTelemetry, 'contract_version' | 'run_id'>) {
    if (this.steps.length >= this.maxSteps) throw new Error('AGENT_TELEMETRY_STEP_LIMIT');
    const value = agentStepTelemetrySchema.parse({ contract_version: 'agent-runtime-v1', run_id: this.run.runId, ...step });
    this.steps.push(value);
    return value;
  }

  list() { return this.steps.slice(); }

  runInfo() { return { ...this.run }; }

  costSummary(): AgentCostSummary {
    let actual = 0; let estimated = 0; let unavailable = 0; let notApplicable = 0; let providerCalls = 0; let toolCalls = 0;
    for (const step of this.steps) {
      if (step.kind === 'tool') toolCalls += 1;
      if (step.provider) providerCalls += 1;
      const cost = Number(step.cost_usd || 0);
      if (step.cost_status === 'actual') actual += cost;
      else if (step.cost_status === 'estimated') estimated += cost;
      else if (step.cost_status === 'unavailable') unavailable += 1;
      else if (step.cost_status === 'not_applicable') notApplicable += 1;
    }
    return agentCostSummarySchema.parse({ contract_version: 'agent-runtime-v1', run_id: this.run.runId, actual_usd: actual.toFixed(12), estimated_usd: estimated.toFixed(12), unavailable_count: unavailable, not_applicable_count: notApplicable, provider_call_count: providerCalls, tool_call_count: toolCalls });
  }
}
