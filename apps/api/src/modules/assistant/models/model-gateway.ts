import type { GroundedGenerationRequest } from '@ai-saas/shared';
import type { IntentClassificationProvider, IntentRoutingResult, AgentReplyScenario, AgentReplyResult } from '../intent-router.js';
import type { GenerationProvider, GenerationResult, ModelRoute } from '../../generation/generation.types.js';
import { AgentRuntimeError } from '../domain/agent-errors.js';
import type { AgentModelPurpose } from './model-purpose.js';
import { AgentModelRoutingPolicy, type AgentModelRoutingDecision } from './model-routing-policy.js';

export type ModelGatewayCall = {
  purpose: AgentModelPurpose;
  route: ModelRoute;
  callNumber: number;
};

export type ModelGatewayResult<T> = { value: T; call: ModelGatewayCall };

export type ModelGatewayOptions = {
  classifier?: IntentClassificationProvider;
  generation?: GenerationProvider;
  maxCalls?: number;
  timeoutMs?: number;
  routing?: AgentModelRoutingPolicy;
};

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new AgentRuntimeError('MODEL_TIMEOUT', 504, true)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Provider-neutral adapter. It adds bounded calls and routing, but does not own usage persistence. */
export class AgentModelGateway {
  private calls = 0;
  private readonly maxCalls: number;
  private readonly timeoutMs: number;
  private readonly routing: AgentModelRoutingPolicy;

  constructor(private readonly options: ModelGatewayOptions = {}) {
    this.maxCalls = Math.max(1, Math.min(20, options.maxCalls ?? 4));
    this.timeoutMs = Math.max(500, Math.min(120_000, options.timeoutMs ?? 30_000));
    this.routing = options.routing || new AgentModelRoutingPolicy();
  }

  get callCount() { return this.calls; }

  private next(purpose: AgentModelPurpose, route: ModelRoute): ModelGatewayCall {
    if (this.calls >= this.maxCalls) throw new AgentRuntimeError('MODEL_CALL_LIMIT', 429, false);
    this.calls += 1;
    return { purpose, route, callNumber: this.calls };
  }

  async classify(message: string, locale: string, context?: unknown): Promise<ModelGatewayResult<IntentRoutingResult>> {
    if (!this.options.classifier) throw new AgentRuntimeError('MODEL_CLASSIFIER_NOT_CONFIGURED', 503, true);
    const call = this.next('planning', 'primary');
    return { value: await withTimeout(this.options.classifier.classify(message, locale, context), this.timeoutMs), call };
  }

  async reply(scenario: AgentReplyScenario, input: Record<string, unknown>): Promise<ModelGatewayResult<AgentReplyResult>> {
    if (!this.options.classifier?.generateReply) throw new AgentRuntimeError('MODEL_REPLY_NOT_CONFIGURED', 503, true);
    const call = this.next('conversation', 'primary');
    return { value: await withTimeout(this.options.classifier.generateReply(scenario, input), this.timeoutMs), call };
  }

  async grounded(request: GroundedGenerationRequest, purpose: 'grounded_composition' | 'repair' = 'grounded_composition', options?: { repairInstruction?: string }): Promise<ModelGatewayResult<GenerationResult>> {
    if (!this.options.generation) throw new AgentRuntimeError('MODEL_GENERATION_NOT_CONFIGURED', 503, true);
    const routeDecision: AgentModelRoutingDecision = this.routing.decide(purpose, { request });
    const call = this.next(purpose, routeDecision.route);
    return { value: await withTimeout(this.options.generation.generate(request, routeDecision.route, options), this.timeoutMs), call };
  }
}
