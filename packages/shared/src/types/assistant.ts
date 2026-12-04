import { z } from 'zod';
import { conversationLocaleSchema } from './conversation.js';
import { groundedResponseSchema } from './grounded.js';
import { assistantLanguageMixIntensitySchema, assistantLanguageModeSchema } from './language.js';

export const assistantTurnKindSchema = z.enum(['social', 'grounded', 'clarification', 'action', 'handoff', 'boundary']);
export const assistantIntentSchema = z.enum([
  'greeting', 'thanks', 'goodbye', 'social', 'sales_discovery', 'product_search',
  'product_comparison', 'order_placement', 'support', 'complaint', 'human_request', 'cancel_handoff', 'language_change', 'out_of_scope',
]);
export const assistantAnswerTypeSchema = z.enum(['general', 'product_details', 'price', 'availability', 'warranty', 'support', 'comparison', 'order_summary', 'language_change', 'handoff']);
export const assistantRequestScopeSchema = z.enum(['specific', 'summary', 'all']);
export const assistantEntityTypeSchema = z.enum(['product', 'brand', 'category', 'unknown']);
export const assistantLookupModeSchema = z.enum(['specific', 'collection', 'recommendation']);
export const assistantSpeechActSchema = z.enum(['greeting', 'introduction', 'question', 'help_request', 'wellbeing', 'follow_up', 'thanks', 'acknowledgement', 'goodbye', 'decline', 'complaint', 'request', 'handoff', 'unknown']);
export const assistantConversationGoalSchema = z.enum(['get_information', 'choose_product', 'resolve_issue', 'complete_purchase', 'casual_conversation', 'speak_to_human', 'end_conversation', 'change_language', 'unknown']);
export const assistantLanguageStyleSchema = z.enum(['english', 'sinhala_script', 'sinhala_romanized', 'tamil_script', 'tamil_romanized', 'mixed', 'unknown']);
export const assistantConfidenceSchema = z.number().min(0).max(1);
export const salesStageSchema = z.enum([
  'new', 'discovery', 'qualified', 'recommendation', 'consideration',
  'conversion_ready', 'support', 'handoff', 'closed',
]);
export const assistantNextActionSchema = z.enum([
  'respond_socially', 'ask_discovery_question', 'clarify_intent', 'search_knowledge',
  'compare_products', 'take_order', 'handle_objection', 'offer_cta', 'request_handoff', 'cancel_handoff', 'change_language', 'set_boundary', 'close_conversation',
]);
export const assistantCapabilitySchema = z.enum(['knowledge_search', 'product_comparison', 'handoff_request', 'order_taking']);
export const assistantBehaviorModeSchema = z.enum(['hybrid', 'agent_led']);
export const assistantBehaviorSurfaceSchema = z.enum(['agent', 'template', 'disabled']);
const safeBehaviorInstructions = z.string().trim().max(2_000).refine((value) => {
  if (!value) return true;
  return !/<\/?[a-z][^>]*>|javascript:|data:text\/html|\b(?:system prompt|developer message|hidden reasoning|api key|password|secret)\b/i.test(value);
}, 'Custom behavior instructions contain a prohibited value.');
export const assistantBehaviorPolicySchema = z.object({
  mode: assistantBehaviorModeSchema,
  greeting: assistantBehaviorSurfaceSchema,
  social: assistantBehaviorSurfaceSchema,
  clarification: assistantBehaviorSurfaceSchema,
  no_evidence: assistantBehaviorSurfaceSchema,
  handoff: assistantBehaviorSurfaceSchema,
  custom_instructions: safeBehaviorInstructions,
}).strict();
export type AssistantBehaviorPolicy = z.infer<typeof assistantBehaviorPolicySchema>;

export const assistantPolicyMetadataSchema = z.object({
  policy_version: z.literal('assistant-policy-v1'),
  route: z.enum(['deterministic', 'provider', 'safe_default']),
  sensitive_action_allowed: z.boolean(),
  fresh_evidence_required: z.boolean(),
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
}).strict();

export const assistantHandoffDecisionSchema = z.object({
  requested: z.boolean(), available: z.boolean(), assigned: z.literal(false),
  reason: z.enum(['customer_requested', 'policy_required', 'unavailable', 'not_requested']),
  message: z.string().min(1).max(500),
}).strict();

export const assistantToolNameSchema = z.enum([
  'knowledge.search', 'catalog.search', 'products.compare', 'handoff.check_availability', 'handoff.request',
]);
export const agentActionSchema = z.enum(['respond_socially', 'retrieve_knowledge', 'search_catalog', 'compare_products', 'request_handoff', 'cancel_handoff', 'clarify', 'set_boundary']);
export const agentPlanSchema = z.object({
  action: agentActionSchema,
  intent: assistantIntentSchema,
  confidence: assistantConfidenceSchema,
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
  tool_name: assistantToolNameSchema.nullable(),
  query: z.string().trim().max(2_000).nullable(),
  product_mentions: z.array(z.string().trim().min(1).max(200)).max(5),
  entity_type: assistantEntityTypeSchema.default('unknown'),
  lookup_mode: assistantLookupModeSchema.default('specific'),
  conversation_goal: assistantConversationGoalSchema.default('unknown'),
  requested_information: z.array(z.string().trim().min(1).max(120)).max(8).default([]),
  missing_information: z.array(z.string().trim().min(1).max(120)).max(8).default([]),
  recommended_action: assistantNextActionSchema.default('clarify_intent'),
  language_style: assistantLanguageStyleSchema.default('unknown'),
}).strict();
export const agentVerificationSchema = z.object({
  status: z.enum(['verified', 'not_applicable', 'rejected']),
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
  evidence_count: z.number().int().nonnegative(),
}).strict();
export const assistantToolRequestSchema = z.object({
  request_id: z.string().uuid(), operation_id: z.string().uuid(), name: assistantToolNameSchema,
  input: z.record(z.string(), z.unknown()), timeout_ms: z.number().int().min(100).max(20_000),
}).strict();
export const assistantToolResultSchema = z.object({
  request_id: z.string().uuid(), name: assistantToolNameSchema, status: z.enum(['completed', 'failed', 'denied', 'timeout']),
  output: z.record(z.string(), z.unknown()).nullable(), error_code: z.string().max(80).nullable(), duration_ms: z.number().int().nonnegative(),
  audit: z.object({ authorized: z.boolean(), idempotent: z.boolean(), usage_attributed: z.boolean() }).strict(),
}).strict();

export const assistantSafeDiagnosticsSchema = z.object({
  contract_version: z.literal('assistant-turn-v1'), intent: assistantIntentSchema, confidence: assistantConfidenceSchema,
  sales_stage: salesStageSchema, next_action: assistantNextActionSchema, route: z.enum(['deterministic', 'provider', 'safe_default']),
  provider_calls: z.number().int().nonnegative(), retrieval_used: z.boolean(), tool_names: z.array(assistantToolNameSchema).max(8),
  tool_results: z.array(z.object({ name: assistantToolNameSchema, status: z.enum(['completed','failed','denied','timeout']), error_code: z.string().max(80).nullable(), duration_ms: z.number().int().nonnegative() }).strict()).max(8),
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
}).strict();

export const assistantTurnResultSchema = z.object({
  contract_version: z.literal('assistant-turn-v1'), kind: assistantTurnKindSchema,
  message: z.string().min(1).max(20_000), grounded: groundedResponseSchema.nullable(),
  intent: assistantIntentSchema, confidence: assistantConfidenceSchema, sales_stage: salesStageSchema,
  next_action: assistantNextActionSchema, policy: assistantPolicyMetadataSchema,
  handoff: assistantHandoffDecisionSchema, tools: z.array(assistantToolResultSchema).max(8),
  diagnostics: assistantSafeDiagnosticsSchema,
}).strict().superRefine((value, ctx) => {
  if (value.kind === 'grounded' && !value.grounded) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['grounded'], message: 'Grounded turns require GroundedResponse.' });
  if (value.kind !== 'grounded' && value.grounded) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['grounded'], message: 'Only grounded turns may include GroundedResponse.' });
});

export const conversionEventTypeSchema = z.enum(['cta_presented', 'product_recommended', 'comparison_presented', 'handoff_requested']);
export const conversionEventSchema = z.object({
  id: z.string().uuid(), conversation_id: z.string().uuid(), operation_id: z.string().uuid(),
  event_type: conversionEventTypeSchema, sales_stage: salesStageSchema,
  safe_metadata: z.record(z.string(), z.unknown()), created_at: z.string(),
}).strict();

export const assistantProfileSchema = z.object({
  assistant_name: z.string().trim().min(1).max(80), company_identity: z.string().trim().min(1).max(300),
  tone: z.enum(['professional', 'friendly', 'warm', 'concise']), response_length: z.enum(['short', 'balanced', 'detailed']),
  welcome_enabled: z.boolean(), welcome_message: z.string().trim().max(500), goodbye_enabled: z.boolean(), goodbye_message: z.string().trim().max(500),
  default_locale: conversationLocaleSchema, supported_locales: z.array(conversationLocaleSchema).min(1).max(20),
  language_mode: assistantLanguageModeSchema.default('follow_customer'), secondary_locale: conversationLocaleSchema.nullable().default(null),
  mix_intensity: assistantLanguageMixIntensitySchema.default('light'),
  sales_objective: z.enum(['assist', 'recommend', 'convert']), cta_wording: z.string().trim().min(1).max(200),
  handoff_wording: z.string().trim().min(1).max(300), enabled_capabilities: z.array(assistantCapabilitySchema).max(3),
}).strict().superRefine((value, ctx) => {
  if (!value.supported_locales.includes(value.default_locale)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['supported_locales'], message: 'Supported locales must include the default locale.' });
  if (value.language_mode === 'mixed') {
    if (!value.secondary_locale) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['secondary_locale'], message: 'A secondary language is required for mixed language mode.' });
    else if (!value.supported_locales.includes(value.secondary_locale)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['secondary_locale'], message: 'The secondary language must be supported.' });
    else if (value.secondary_locale === value.default_locale) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['secondary_locale'], message: 'The secondary language must differ from the default language.' });
  }
});

export const assistantIntentDecisionSchema = z.object({
  intent: assistantIntentSchema, confidence: assistantConfidenceSchema, route: z.enum(['deterministic', 'provider', 'safe_default']),
  reason_code: z.string().regex(/^[A-Z0-9_]{2,80}$/),
  speech_act: assistantSpeechActSchema.default('question'),
  answer_type: assistantAnswerTypeSchema.default('general'),
  scope: assistantRequestScopeSchema.default('summary'),
  customer_name: z.string().trim().min(1).max(120).nullable().default(null),
  casual_reply: z.string().trim().min(1).max(1_000).nullable().default(null),
  canonical_query: z.string().trim().min(1).max(2_000).nullable().default(null),
  product_mentions: z.array(z.string().trim().min(1).max(200)).max(5).default([]),
  entity_type: assistantEntityTypeSchema.default('unknown'),
  lookup_mode: assistantLookupModeSchema.default('specific'),
  requested_locale: conversationLocaleSchema.nullable().default(null),
  conversation_goal: assistantConversationGoalSchema.default('unknown'),
  requested_information: z.array(z.string().trim().min(1).max(120)).max(8).default([]),
  missing_information: z.array(z.string().trim().min(1).max(120)).max(8).default([]),
  recommended_action: assistantNextActionSchema.default('clarify_intent'),
  language_style: assistantLanguageStyleSchema.default('unknown'),
}).strict();

export type AssistantTurnResult = z.infer<typeof assistantTurnResultSchema>;
export type AssistantIntentDecision = z.infer<typeof assistantIntentDecisionSchema>;
export type AssistantAnswerType = z.infer<typeof assistantAnswerTypeSchema>;
export type AssistantRequestScope = z.infer<typeof assistantRequestScopeSchema>;
export type AssistantEntityType = z.infer<typeof assistantEntityTypeSchema>;
export type AssistantLookupMode = z.infer<typeof assistantLookupModeSchema>;
export type AssistantSpeechAct = z.infer<typeof assistantSpeechActSchema>;
export type AssistantConversationGoal = z.infer<typeof assistantConversationGoalSchema>;
export type AssistantLanguageStyle = z.infer<typeof assistantLanguageStyleSchema>;
export type AssistantProfile = z.infer<typeof assistantProfileSchema>;
export type SalesStage = z.infer<typeof salesStageSchema>;
export type AssistantNextAction = z.infer<typeof assistantNextActionSchema>;
export type AssistantToolResult = z.infer<typeof assistantToolResultSchema>;
export type AgentAction = z.infer<typeof agentActionSchema>;
export type AgentPlan = z.infer<typeof agentPlanSchema>;
export type AgentVerification = z.infer<typeof agentVerificationSchema>;
