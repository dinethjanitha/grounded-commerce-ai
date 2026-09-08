import { z } from 'zod';
import { assistantToolNameSchema, assistantLanguageStyleSchema } from './assistant.js';

/**
 * Versioned contracts for the next agent runtime. These are deliberately
 * separate from the current assistant-turn contract so the new runtime can
 * be introduced behind a feature flag without changing existing channels.
 */
export const agentRuntimeContractVersion = 'agent-runtime-v1' as const;

export const agentRuntimeModeSchema = z.enum(['legacy', 'agent_v2_shadow', 'agent_v2_canary', 'agent_v2']);
export const agentContextAuthoritySchema = z.enum(['authoritative', 'context_only', 'untrusted_data']);
export const agentDecisionActionSchema = z.enum([
  'respond', 'clarify', 'use_tool', 'request_handoff', 'confirm_action', 'finish',
]);
export const agentStepKindSchema = z.enum([
  'preflight', 'context', 'decision', 'authorization', 'tool', 'observation',
  'composition', 'verification', 'repair', 'persistence',
]);
export const agentStepStatusSchema = z.enum(['started', 'completed', 'failed', 'denied', 'timeout', 'cancelled']);
export const agentToolRiskSchema = z.enum(['read_public', 'read_customer', 'write_reversible', 'write_sensitive']);
export const agentRetrievalOutcomeSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  outcome: z.enum(['exact', 'alternative', 'partial', 'not_found', 'conflict', 'unavailable']),
  requested_entities: z.array(z.string().trim().min(1).max(200)).max(5),
  evidence_reference_ids: z.array(z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/)).max(30),
  alternative_reference_ids: z.array(z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/)).max(10),
  exact_match: z.boolean(),
  error_code: z.string().regex(/^[A-Z0-9_]{2,80}$/).nullable(),
}).strict();

const boundedKey = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/);

export type AgentJsonValue = string | number | boolean | null | AgentJsonValue[] | { [key: string]: AgentJsonValue };
export const agentJsonValueSchema: z.ZodType<AgentJsonValue> = z.lazy(() => z.union([
  z.string().max(8_000), z.number().finite(), z.boolean(), z.null(),
  z.array(agentJsonValueSchema).max(50),
  z.record(boundedKey, agentJsonValueSchema).refine((value) => Object.keys(value).length <= 50, 'Object has too many keys.'),
]));

const agentJsonObjectSchema = z.record(boundedKey, agentJsonValueSchema)
  .refine((value) => Object.keys(value).length <= 50, 'Object has too many keys.');

export const agentContextSectionSchema = z.object({
  authority: agentContextAuthoritySchema,
  source: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/),
  data: agentJsonValueSchema,
}).strict();

export const agentContextEnvelopeSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  memory: agentContextSectionSchema,
  customer_context: agentContextSectionSchema,
  verified_entities: agentContextSectionSchema,
  tenant_policy: agentContextSectionSchema,
  platform_constraints: agentContextSectionSchema,
  token_estimate: z.number().int().nonnegative().max(20_000),
  cache_status: z.enum(['hit', 'miss', 'supplied']).optional(),
}).strict();

export const agentToolDefinitionSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  name: assistantToolNameSchema,
  version: z.string().regex(/^v[0-9]+$/),
  risk: agentToolRiskSchema,
  required_entitlement: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/).nullable(),
  allowed_channels: z.array(z.enum(['playground', 'web', 'whatsapp'])).min(1).max(3),
  allowed_states: z.array(z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/)).min(1).max(20),
  requires_confirmation: z.boolean(),
  timeout_ms: z.number().int().min(100).max(20_000),
}).strict();

export const agentToolRequestV1Schema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  tool_call_id: z.string().uuid(),
  name: assistantToolNameSchema,
  version: z.string().regex(/^v[0-9]+$/),
  input: agentJsonObjectSchema,
  idempotency_key: z.string().uuid().nullable(),
  requires_confirmation: z.boolean(),
}).strict();

export const agentDecisionSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  action: agentDecisionActionSchema,
  goal: z.string().trim().min(1).max(500),
  confidence: z.number().min(0).max(1),
  response: z.string().trim().max(4_000).nullable(),
  tool_request: agentToolRequestV1Schema.nullable(),
  language_style: assistantLanguageStyleSchema,
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
}).strict().superRefine((value, ctx) => {
  if (value.action === 'use_tool' && !value.tool_request) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tool_request'], message: 'Tool actions require a tool request.' });
  }
  if (value.action !== 'use_tool' && value.tool_request) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tool_request'], message: 'Only tool actions may include a tool request.' });
  }
  if ((value.action === 'respond' || value.action === 'finish') && !value.response) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['response'], message: 'Response actions require response text.' });
  }
});

export const agentToolResultV1Schema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  tool_call_id: z.string().uuid(),
  name: assistantToolNameSchema,
  version: z.string().regex(/^v[0-9]+$/),
  status: z.enum(['completed', 'failed', 'denied', 'timeout', 'cancelled']),
  output: agentJsonObjectSchema.nullable(),
  error_code: z.string().regex(/^[A-Z0-9_]{2,80}$/).nullable(),
  duration_ms: z.number().int().nonnegative(),
  authorized: z.boolean(),
  idempotent: z.boolean(),
  usage_attributed: z.boolean(),
  evidence_reference_ids: z.array(z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/)).max(30),
}).strict();

export const agentObservationSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  tool_results: z.array(agentToolResultV1Schema).max(3),
  continue_reason: z.string().regex(/^[A-Z0-9_]{2,80}$/),
  next_action: agentDecisionActionSchema,
}).strict();

export const agentResponseDraftSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  content: z.string().trim().min(1).max(20_000),
  language_style: assistantLanguageStyleSchema,
  evidence_reference_ids: z.array(z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/)).max(30),
  requires_verification: z.boolean(),
}).strict();

export const agentVerificationResultSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  status: z.enum(['passed', 'repair_required', 'rejected']),
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
  checks: z.array(z.object({
    name: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/),
    passed: z.boolean(),
  }).strict()).max(30),
}).strict();

export const agentRunStateSchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  run_id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  operation_id: z.string().uuid(),
  request_id: z.string().trim().min(1).max(200),
  mode: agentRuntimeModeSchema,
  step_number: z.number().int().nonnegative().max(20),
  tool_iterations: z.number().int().nonnegative().max(3),
  decision: agentDecisionSchema.nullable(),
  observations: z.array(agentObservationSchema).max(3),
  draft: agentResponseDraftSchema.nullable(),
  verification: agentVerificationResultSchema.nullable(),
}).strict();

export const agentStepTelemetrySchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  run_id: z.string().uuid(),
  step_id: z.string().uuid(),
  step_number: z.number().int().positive().max(20),
  kind: agentStepKindSchema,
  status: agentStepStatusSchema,
  provider: z.string().max(120).nullable(),
  model: z.string().max(200).nullable(),
  purpose: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/).nullable(),
  prompt_tokens: z.number().int().nonnegative().nullable(),
  completion_tokens: z.number().int().nonnegative().nullable(),
  total_tokens: z.number().int().nonnegative().nullable(),
  cost_usd: z.string().regex(/^\d+(?:\.\d{1,12})?$/).nullable(),
  cost_status: z.enum(['actual', 'estimated', 'unavailable', 'not_applicable']).nullable(),
  latency_ms: z.number().int().nonnegative(),
  error_code: z.string().regex(/^[A-Z0-9_]{2,80}$/).nullable(),
}).strict();

export const agentSafeDiagnosticsV1Schema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  run_id: z.string().uuid(),
  mode: agentRuntimeModeSchema,
  outcome: z.enum(['completed', 'clarification', 'handoff', 'failed', 'cancelled']),
  decision_action: agentDecisionActionSchema.nullable(),
  tool_iterations: z.number().int().nonnegative().max(3),
  provider_calls: z.number().int().nonnegative().max(20),
  tool_calls: z.number().int().nonnegative().max(10),
  verification_status: agentVerificationResultSchema.shape.status.nullable(),
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
}).strict();

export const agentCostSummarySchema = z.object({
  contract_version: z.literal(agentRuntimeContractVersion),
  run_id: z.string().uuid(),
  actual_usd: z.string().regex(/^\d+(?:\.\d{1,12})?$/),
  estimated_usd: z.string().regex(/^\d+(?:\.\d{1,12})?$/),
  unavailable_count: z.number().int().nonnegative(),
  not_applicable_count: z.number().int().nonnegative(),
  provider_call_count: z.number().int().nonnegative(),
  tool_call_count: z.number().int().nonnegative(),
}).strict();

export type AgentRuntimeMode = z.infer<typeof agentRuntimeModeSchema>;
export type AgentContextAuthority = z.infer<typeof agentContextAuthoritySchema>;
export type AgentContextSection = z.infer<typeof agentContextSectionSchema>;
export type AgentContextEnvelope = z.infer<typeof agentContextEnvelopeSchema>;
export type AgentDecision = z.infer<typeof agentDecisionSchema>;
export type AgentToolDefinition = z.infer<typeof agentToolDefinitionSchema>;
export type AgentRetrievalOutcome = z.infer<typeof agentRetrievalOutcomeSchema>;
export type AgentToolRequestV1 = z.infer<typeof agentToolRequestV1Schema>;
export type AgentToolResultV1 = z.infer<typeof agentToolResultV1Schema>;
export type AgentObservation = z.infer<typeof agentObservationSchema>;
export type AgentResponseDraft = z.infer<typeof agentResponseDraftSchema>;
export type AgentVerificationResult = z.infer<typeof agentVerificationResultSchema>;
export type AgentRunState = z.infer<typeof agentRunStateSchema>;
export type AgentStepTelemetry = z.infer<typeof agentStepTelemetrySchema>;
export type AgentSafeDiagnosticsV1 = z.infer<typeof agentSafeDiagnosticsV1Schema>;
export type AgentCostSummary = z.infer<typeof agentCostSummarySchema>;
