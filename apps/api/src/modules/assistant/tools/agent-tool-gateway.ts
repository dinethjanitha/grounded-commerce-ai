import {
  agentToolRequestV1Schema,
  agentToolResultV1Schema,
  type AgentToolRequestV1,
  type AgentToolResultV1,
} from '@ai-saas/shared';
import crypto from 'node:crypto';
import { ToolRegistry } from '../tool-registry.js';
import { ToolAuthorizationService } from '../policy/tool-authorization.service.js';
import { AgentToolCatalog } from './agent-tool-catalog.js';
import { defaultAgentToolDefinitions } from './default-agent-tools.js';
import type { AgentExecutionContext } from '../domain/agent-types.js';
import { resolveRetrievalOutcome } from '../../retrieval/retrieval-resolution.js';
import { sanitizeAgentToolOutput } from '../policy/agent-security-boundary.js';

function outputRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function evidenceIds(output: Record<string, unknown> | null): string[] {
  const evidence = output?.evidence;
  if (!Array.isArray(evidence)) return [];
  return evidence.slice(0, 30).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    const id = value.reference_id || value.id || value.source_reference;
    return typeof id === 'string' && id.length <= 120 ? [id] : [];
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error('TOOL_TIMEOUT')), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class AgentToolGateway {
  private readonly catalog: AgentToolCatalog;

  constructor(
    private readonly registry = new ToolRegistry(),
    private readonly authorization = new ToolAuthorizationService(),
    catalog?: AgentToolCatalog,
  ) {
    this.catalog = catalog || new AgentToolCatalog();
    if (!catalog) {
      for (const definition of defaultAgentToolDefinitions) this.catalog.register({ definition, execute: async () => ({}) });
    }
  }

  definitions() { return this.catalog.list(); }

  async execute(requestInput: AgentToolRequestV1, context: AgentExecutionContext): Promise<AgentToolResultV1> {
    const request = agentToolRequestV1Schema.parse(requestInput);
    const definition = this.catalog.get(request.name);
    const started = performance.now();
    if (!definition || definition.definition.version !== request.version) {
      return agentToolResultV1Schema.parse({
        contract_version: 'agent-runtime-v1', tool_call_id: request.tool_call_id, name: request.name, version: request.version,
        status: 'denied', output: null, error_code: 'TOOL_NOT_REGISTERED', duration_ms: Math.round(performance.now() - started),
        authorized: false, idempotent: true, usage_attributed: false, evidence_reference_ids: [],
      });
    }
    if (request.requires_confirmation !== definition.definition.requires_confirmation) {
      return agentToolResultV1Schema.parse({
        contract_version: 'agent-runtime-v1', tool_call_id: request.tool_call_id, name: request.name, version: request.version,
        status: 'denied', output: null, error_code: 'TOOL_METADATA_MISMATCH', duration_ms: Math.round(performance.now() - started),
        authorized: false, idempotent: true, usage_attributed: false, evidence_reference_ids: [],
      });
    }
    if ((definition.definition.risk === 'write_reversible' || definition.definition.risk === 'write_sensitive') && !request.idempotency_key) {
      return agentToolResultV1Schema.parse({
        contract_version: 'agent-runtime-v1', tool_call_id: request.tool_call_id, name: request.name, version: request.version,
        status: 'denied', output: null, error_code: 'IDEMPOTENCY_KEY_REQUIRED', duration_ms: Math.round(performance.now() - started),
        authorized: false, idempotent: false, usage_attributed: false, evidence_reference_ids: [],
      });
    }
    const decision = await this.authorization.authorize(definition.definition, context);
    if (!decision.allowed) {
      return agentToolResultV1Schema.parse({
        contract_version: 'agent-runtime-v1', tool_call_id: request.tool_call_id, name: request.name, version: request.version,
        status: 'denied', output: null, error_code: decision.reasonCode, duration_ms: Math.round(performance.now() - started),
        authorized: false, idempotent: true, usage_attributed: false, evidence_reference_ids: [],
      });
    }
    let result: Awaited<ReturnType<ToolRegistry['execute']>>;
    try {
      const { requested_entities: requestedEntities, ...toolInput } = request.input;
      result = await withTimeout(this.registry.execute(request.name, toolInput, {
        tenantId: context.tenantId, conversationId: context.conversationId, operationId: context.operationId,
        requestId: context.requestId, role: context.role,
      }), definition.definition.timeout_ms);
    } catch (error) {
      const timeout = error instanceof Error && error.message === 'TOOL_TIMEOUT';
      return agentToolResultV1Schema.parse({
        contract_version: 'agent-runtime-v1', tool_call_id: request.tool_call_id, name: request.name, version: request.version,
        status: timeout ? 'timeout' : 'failed', output: null, error_code: timeout ? 'TOOL_TIMEOUT' : 'TOOL_EXECUTION_FAILED',
        duration_ms: Math.round(performance.now() - started), authorized: decision.allowed,
        idempotent: true, usage_attributed: false, evidence_reference_ids: [],
      });
    }
    let output = outputRecord(sanitizeAgentToolOutput(result.output));
    if (output && (request.name === 'knowledge.search' || request.name === 'catalog.search' || request.name === 'products.compare')) {
      const evidence = Array.isArray(output.evidence) ? output.evidence : [];
      const requested = Array.isArray(request.input.requested_entities) ? request.input.requested_entities.filter((value): value is string => typeof value === 'string') : [];
      output = { ...output, resolution: resolveRetrievalOutcome(evidence, requested) };
    }
    return agentToolResultV1Schema.parse({
      contract_version: 'agent-runtime-v1', tool_call_id: request.tool_call_id, name: request.name, version: request.version,
      status: result.status === 'timeout' ? 'timeout' : result.status === 'completed' ? 'completed' : result.status === 'denied' ? 'denied' : 'failed',
      output, error_code: result.error_code, duration_ms: Math.round(performance.now() - started),
      authorized: decision.allowed && result.audit.authorized, idempotent: result.audit.idempotent,
      usage_attributed: result.audit.usage_attributed, evidence_reference_ids: evidenceIds(output),
    });
  }
}
