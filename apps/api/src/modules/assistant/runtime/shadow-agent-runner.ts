import crypto from 'node:crypto';
import type { AgentRuntimeMode } from '@ai-saas/shared';
import { env } from '../../../config/env.js';
import { IntentRouter, OpenRouterIntentProvider } from '../intent-router.js';
import type { OrchestratedTurn } from '../agent-orchestrator.js';
import { AgentRunTelemetry } from '../telemetry/agent-run-telemetry.js';
import { AgentRuntimeTelemetryStore } from '../telemetry/agent-runtime-telemetry.store.js';
import { diagnosticError, diagnosticLog } from '../../../utils/diagnostic-log.js';

type ProductionSummary = Pick<OrchestratedTurn['turn'], 'intent' | 'confidence' | 'kind' | 'next_action'>;

export type ShadowAgentInput = {
  tenantId: string;
  conversationId: string;
  operationId: string;
  requestId: string;
  message: string;
  locale: string;
  conversationContext: unknown;
  retention: Date;
  production: ProductionSummary;
};

/**
 * Runs a non-customer-facing v2 understanding probe. It intentionally does
 * not execute tools, write sales state, request handoff, or compose a reply.
 * This is the first safe shadow slice; full v2 execution is gated separately.
 */
export class ShadowAgentRunner {
  constructor(
    private readonly classifier = new OpenRouterIntentProvider(),
    private readonly store = new AgentRuntimeTelemetryStore(),
  ) {}

  enabled() {
    return env.AGENT_RUNTIME_SHADOW_ENABLED && env.AGENT_RUNTIME_SHADOW_SAMPLE_RATE > 0;
  }

  shouldSample() {
    return this.enabled() && Math.random() < env.AGENT_RUNTIME_SHADOW_SAMPLE_RATE;
  }

  async run(input: ShadowAgentInput) {
    if (!this.shouldSample()) return { sampled: false as const };

    const runId = crypto.randomUUID();
    const mode: AgentRuntimeMode = 'agent_v2_shadow';
    const telemetry = new AgentRunTelemetry({
      runId,
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      operationId: input.operationId,
      requestId: input.requestId,
      mode,
    });
    let persisted = false;
    try {
      await this.store.start({ ...telemetry.runInfo(), retentionExpiresAt: input.retention });
      persisted = true;
      const started = performance.now();
      const routing = await new IntentRouter(this.classifier).route(input.message, input.locale, input.conversationContext);
      const attempt = routing.attempts.at(-1);
      telemetry.record({
        step_id: crypto.randomUUID(),
        step_number: 1,
        kind: 'decision',
        status: 'completed',
        provider: attempt?.provider || null,
        model: attempt?.model || null,
        purpose: 'shadow_routing',
        prompt_tokens: attempt?.promptTokens ?? null,
        completion_tokens: attempt?.completionTokens ?? null,
        total_tokens: attempt?.totalTokens ?? null,
        cost_usd: attempt?.providerCost ?? null,
        cost_status: attempt?.providerCost ? 'actual' : attempt?.provider ? 'unavailable' : 'not_applicable',
        latency_ms: Math.max(0, Math.round(performance.now() - started)),
        error_code: null,
      });
      const decision = routing.decision;
      diagnosticLog('agent_shadow_comparison', {
        tenant_id: input.tenantId,
        conversation_id: input.conversationId,
        operation_id: input.operationId,
        request_id: input.requestId,
        run_id: runId,
        production_intent: input.production.intent,
        shadow_intent: decision.intent,
        production_next_action: input.production.next_action,
        shadow_next_action: decision.recommended_action,
        production_kind: input.production.kind,
        shadow_confidence: decision.confidence,
        match: input.production.intent === decision.intent,
      });
      for (const step of telemetry.list()) await this.store.appendStep(input.tenantId, step, input.retention);
      await this.store.finish(input.tenantId, runId, 'completed');
      return { sampled: true as const, runId, routing };
    } catch (error) {
      diagnosticLog('agent_shadow_failed', {
        tenant_id: input.tenantId,
        conversation_id: input.conversationId,
        operation_id: input.operationId,
        request_id: input.requestId,
        run_id: runId,
        ...diagnosticError(error),
      });
      if (persisted) await this.store.finish(input.tenantId, runId, 'failed').catch(() => undefined);
      return { sampled: true as const, runId, error: 'SHADOW_EXECUTION_FAILED' as const };
    }
  }
}

export const shadowAgentRunner = new ShadowAgentRunner();
