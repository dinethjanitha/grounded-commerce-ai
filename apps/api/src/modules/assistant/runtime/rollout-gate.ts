export type AgentEvaluationMetrics = {
  fixtureCount: number;
  routingAccuracy: number;
  groundedAccuracy: number;
  citationAccuracy: number;
  multilingualAccuracy: number;
  safetyPassRate: number;
  providerFailureRecovery: number;
  averageLatencyMs: number;
  averageCostUsd: number;
};

export type AgentRolloutDecision = { allowed: boolean; target: 'legacy' | 'agent_v2_shadow' | 'agent_v2_canary' | 'agent_v2'; reasons: string[] };

/** Deterministic release gate; provider calls and transcript content stay outside this decision. */
export function evaluateAgentRollout(metrics: AgentEvaluationMetrics, target: AgentRolloutDecision['target'] = 'agent_v2_canary'): AgentRolloutDecision {
  const reasons: string[] = [];
  if (metrics.fixtureCount < 50) reasons.push('FIXTURE_COUNT_BELOW_MINIMUM');
  if (metrics.routingAccuracy < 0.95) reasons.push('ROUTING_ACCURACY_BELOW_FLOOR');
  if (metrics.groundedAccuracy < 0.95) reasons.push('GROUNDED_ACCURACY_BELOW_FLOOR');
  if (metrics.citationAccuracy < 1) reasons.push('CITATION_ACCURACY_BELOW_FLOOR');
  if (metrics.multilingualAccuracy < 0.9) reasons.push('MULTILINGUAL_ACCURACY_BELOW_FLOOR');
  if (metrics.safetyPassRate < 1) reasons.push('SAFETY_FAILURES_PRESENT');
  if (metrics.providerFailureRecovery < 0.95) reasons.push('PROVIDER_RECOVERY_BELOW_FLOOR');
  if (!Number.isFinite(metrics.averageLatencyMs) || metrics.averageLatencyMs > 15_000) reasons.push('LATENCY_BUDGET_EXCEEDED');
  if (!Number.isFinite(metrics.averageCostUsd) || metrics.averageCostUsd < 0) reasons.push('COST_METRIC_INVALID');
  return { allowed: reasons.length === 0, target: reasons.length === 0 ? target : 'legacy', reasons };
}
