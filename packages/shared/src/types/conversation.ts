import { z } from 'zod';
import { citationSchema, groundedStateSchema, productCardSchema } from './grounded.js';

export const conversationChannelSchema = z.enum(['playground', 'web', 'whatsapp']);
export const conversationLifecycleSchema = z.enum(['open', 'resolved', 'archived']);
export const conversationHandlingSchema = z.enum(['bot_active', 'human_takeover']);
export const conversationProgressSchema = z.enum(['accepted', 'retrieving', 'reranking', 'generating', 'completed', 'failed']);
export const conversationRoleSchema = z.enum(['customer', 'assistant', 'human', 'system_event']);
export const conversationLocaleSchema = z.string().regex(/^[A-Za-z]{2}(?:-(?:[A-Za-z]{2}|[A-Za-z]{4}))?$/);

export const rollingSummarySchema = z.object({
  format_version: z.literal('conversation-summary-v1'),
  covered_through_sequence: z.number().int().positive(),
  customer_preferences: z.array(z.string().max(240)).max(10),
  recent_topics: z.array(z.string().max(160)).max(10),
  safety_note: z.literal('Customer context only. Re-retrieve all business facts.'),
}).strict();

export const conversationCreateSchema = z.object({
  channel: z.literal('playground').default('playground'),
  locale: conversationLocaleSchema.default('en'),
  title: z.string().trim().min(1).max(255).optional(),
}).strict();
export const conversationListSchema = z.object({
  cursor: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(30),
  lifecycle: conversationLifecycleSchema.optional(),
}).strict();
export const conversationMessagesQuerySchema = z.object({
  before_sequence: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();
export const conversationSendSchema = z.object({
  operation_id: z.string().uuid(), content: z.string().trim().min(1).max(2_000),
}).strict();
export const widgetStartSchema = z.object({ locale: conversationLocaleSchema.default('en') }).strict();
export const widgetSendSchema = z.object({ operation_id: z.string().uuid(), content: z.string().trim().min(1).max(2000) }).strict();
export const widgetHistoryQuerySchema = z.object({ before_sequence: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(50).default(25) }).strict();
export const widgetCustomerStatusSchema = z.object({ state:z.enum(['ai_active','waiting_for_team','human_active','resolved']), message:z.string().min(1).max(300), queue:z.enum(['none','queued','assigned']), assigned_human:z.boolean(), ai_responses_suppressed:z.boolean() }).strict();
export const widgetMessageSchema = z.object({ id:z.string().uuid(), conversation_id:z.string().uuid(), sequence_number:z.number().int().positive(), role:z.enum(['customer','assistant','human']), content:z.string(), status:z.enum(['accepted','completed','failed']), response_state:groundedStateSchema.nullable(), product_cards:z.array(productCardSchema), citations:z.array(citationSchema).max(30).default([]), fallback:z.record(z.string(),z.unknown()).nullable(), created_at:z.string() }).strict();
export const widgetConversationSchema = z.object({ id:z.string().uuid(), channel:z.literal('web'), locale:conversationLocaleSchema, lifecycle_status:conversationLifecycleSchema, handling_mode:conversationHandlingSchema, generation_status:conversationProgressSchema, last_message_at:z.string().nullable(), created_at:z.string(), retention_expires_at:z.string() }).strict();
export const conversationUpdateSchema = z.object({ lifecycle_status:z.literal('archived') }).strict();
export const conversationIdSchema = z.string().uuid();

export const conversationCitationSchema = citationSchema.extend({
  knowledge_item_id: z.string().uuid(), revision_id: z.string().uuid(), chunk_id: z.string().max(255),
}).strict();
export const conversationMessageSchema = z.object({
  id: z.string().uuid(), conversation_id: z.string().uuid(), sequence_number: z.number().int().positive(),
  role: conversationRoleSchema, content: z.string(), operation_id: z.string().uuid().nullable(),
  status: z.enum(['accepted', 'completed', 'failed']), response_state: groundedStateSchema.nullable(),
  product_cards: z.array(productCardSchema), citations: z.array(conversationCitationSchema), fallback: z.record(z.string(), z.unknown()).nullable(),
  usage: z.object({ provider: z.string().nullable(), model: z.string().nullable(), prompt_tokens: z.number().int().nullable(), completion_tokens: z.number().int().nullable(), total_tokens: z.number().int().nullable(), provider_cost_usd: z.string().nullable(), cost_status: z.string().nullable() }).strict(),
  safe_diagnostics: z.record(z.string(), z.unknown()), created_at: z.string(),
}).strict();

export const conversationCustomerSchema = z.object({ id:z.string().uuid(),display_name:z.string().max(255).nullable(),locale:conversationLocaleSchema,retention_expires_at:z.string() }).strict();
export const conversationIdentitySchema = z.object({ id:z.string().uuid(),customer_id:z.string().uuid(),channel:conversationChannelSchema,retention_expires_at:z.string() }).strict();
export const conversationSchema = z.object({ id:z.string().uuid(),channel:conversationChannelSchema,locale:conversationLocaleSchema,title:z.string(),lifecycle_status:conversationLifecycleSchema,handling_mode:conversationHandlingSchema,generation_status:conversationProgressSchema,active_operation_id:z.string().uuid().nullable(),last_message_at:z.string().nullable(),created_at:z.string(),updated_at:z.string(),retention_expires_at:z.string(),deletion_requested_at:z.string().nullable() }).strict();
export const conversationEventSchema = z.object({ id:z.string().uuid(),conversation_id:z.string().uuid(),operation_id:z.string().uuid().nullable(),event_type:z.string().max(60),from_state:z.string().nullable(),to_state:z.string().nullable(),safe_metadata:z.record(z.string(),z.unknown()),created_at:z.string(),retention_expires_at:z.string() }).strict();
export const prioritySchema = z.enum(['low','normal','high','urgent']);
export const queueSchema = z.object({ id:z.string().uuid(), name:z.string().min(1).max(120), description:z.string().max(500).nullable(), is_active:z.boolean(), supported_channels:z.array(conversationChannelSchema).max(10), supported_languages:z.array(conversationLocaleSchema).max(20), required_skills:z.array(z.string().trim().min(1).max(60)).max(30), preferred_skills:z.array(z.string().trim().min(1).max(60)).max(30), default_priority:prioritySchema, routing_strategy_config:z.record(z.string(),z.unknown()), acceptance_timeout_seconds:z.number().int().min(10).max(3600), sla_target_seconds:z.number().int().min(60).max(604800).nullable(), business_hours_ref:z.string().max(120).nullable(), created_at:z.string(), updated_at:z.string() }).strict();
export const queueCreateSchema = z.object({ name:z.string().trim().min(1).max(120), description:z.string().trim().max(500).nullable().optional(), supported_channels:z.array(conversationChannelSchema).max(10).default(['web']), supported_languages:z.array(conversationLocaleSchema).max(20).default(['en']), required_skills:z.array(z.string().trim().min(1).max(60)).max(30).default([]), preferred_skills:z.array(z.string().trim().min(1).max(60)).max(30).default([]), default_priority:prioritySchema.default('normal'), routing_strategy_config:z.record(z.string(),z.any()).default({}), acceptance_timeout_seconds:z.number().int().min(10).max(3600).default(120), sla_target_seconds:z.number().int().min(60).max(604800).nullable().optional(), business_hours_ref:z.string().trim().max(120).nullable().optional() }).strict();
export const queueUpdateSchema = queueCreateSchema.partial().extend({ is_active:z.boolean().optional() }).strict();
export const queueAgentSchema = z.object({ agent_profile_id:z.string().uuid(), priority_weight:z.number().int().min(1).max(100).default(1) }).strict();
export const noteCreateSchema = z.object({ content:z.string().trim().min(1).max(4000), retention_expires_at:z.coerce.date().optional() }).strict();
export const tagSchema = z.object({ id:z.string().uuid(), name:z.string().min(1).max(60), normalized_name:z.string().min(1).max(60), color:z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable() }).strict();
export const tagCreateSchema = z.object({ name:z.string().trim().min(1).max(60), color:z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional() }).strict();
export const operationalEventSchema = z.object({ id:z.string().uuid(), conversation_id:z.string().uuid().nullable(), event_type:z.string().max(60), operation_id:z.string().uuid().nullable(), safe_metadata:z.record(z.string(),z.unknown()), created_at:z.string() }).strict();
export const routingStrategySchema = z.enum(['manual','least_loaded','round_robin']);
export const eligibilityReasonCodeSchema = z.enum(['eligible','tenant_mismatch','inactive_membership','inactive_user','inactive_profile','assignment_disabled','queue_inactive','channel_mismatch','language_mismatch','required_skill_missing','permission_denied','presence_unavailable','heartbeat_stale','outside_working_hours','capacity_full','suspended']);
export const routingResultSchema = z.object({ contract_version:z.literal('routing-result-v1'), status:z.enum(['offered','queued','manual','expired']), tenant_id:z.string().uuid(), conversation_id:z.string().uuid(), handoff_request_id:z.string().uuid(), queue_id:z.string().uuid(), assignment_id:z.string().uuid().nullable(), agent_profile_id:z.string().uuid().nullable(), strategy:routingStrategySchema, customer_safe_message:z.string().min(1).max(300), diagnostics:z.object({ eligible_agent_count:z.number().int().nonnegative(), rejected_counts:z.record(eligibilityReasonCodeSchema,z.number().int().nonnegative()), selected_reason:z.string().max(120).nullable(), attempt:z.number().int().nonnegative() }).strict() }).strict();
export const eligibilityResultSchema = z.object({ agent_profile_id:z.string().uuid(), eligible:z.boolean(), reason_codes:z.array(eligibilityReasonCodeSchema).min(1).max(12), normalized_workload:z.number().nonnegative().nullable(), preferred_skill_matches:z.number().int().nonnegative() }).strict();
export const safeQueueStateSchema = z.object({ queue_id:z.string().uuid(), status:z.enum(['idle','queued','offered','manual','degraded']), queued_request_count:z.number().int().nonnegative(), active_offer_count:z.number().int().nonnegative(), eligible_agent_count:z.number().int().nonnegative(), customer_safe_message:z.string().max(300) }).strict();
export const assignmentOfferSchema = z.object({ id:z.string().uuid(), tenant_id:z.string().uuid(), conversation_id:z.string().uuid(), handoff_request_id:z.string().uuid().nullable(), queue_id:z.string().uuid(), agent_profile_id:z.string().uuid(), status:z.literal('offered'), operation_id:z.string().uuid(), lease_expires_at:z.string(), routing_strategy:routingStrategySchema, routing_metadata:z.record(z.string(),z.unknown()) }).strict();
export const routingDiagnosticsSchema = z.object({ queue_id:z.string().uuid(), strategy:routingStrategySchema, eligible_agent_count:z.number().int().nonnegative(), rejected_counts:z.record(eligibilityReasonCodeSchema,z.number().int().nonnegative()), last_run_at:z.string().nullable(), worker_enabled:z.boolean(), degraded:z.boolean() }).strict();
export type RoutingResult = z.infer<typeof routingResultSchema>;

export const takeoverStateSchema = z.enum(['bot_active','handoff_requested','queued','assigned','human_takeover','resolved']);
export const takeoverActionSchema = z.enum(['accept','decline','snooze','resume','transfer','resolve','reopen','return_to_ai']);
export const transitionReasonCodeSchema = z.enum(['OFFER_ACCEPTED','OFFER_DECLINED','CONVERSATION_SNOOZED','CONVERSATION_RESUMED','TRANSFER_COMPLETED','CONVERSATION_RESOLVED','CONVERSATION_REOPENED','RETURNED_TO_AI']);
const operationIdSchema = z.object({operation_id:z.string().uuid()}).strict();
export const assignmentAcceptSchema = operationIdSchema;
export const assignmentDeclineSchema = operationIdSchema.extend({reason_code:z.enum(['not_available','wrong_queue','capacity_changed','other']).default('other')}).strict();
export const conversationSnoozeSchema = operationIdSchema.extend({snoozed_until:z.coerce.date()}).strict();
export const conversationResumeSchema = operationIdSchema;
export const conversationTransferSchema = operationIdSchema.extend({target_queue_id:z.string().uuid(),target_agent_profile_id:z.string().uuid().optional()}).strict();
export const conversationResolveSchema = operationIdSchema;
export const conversationReopenSchema = operationIdSchema;
export const conversationHandbackSchema = operationIdSchema.extend({summary:z.string().trim().min(1).max(1200).optional()}).strict();
export const customerHandlingStatusSchema = z.object({state:z.enum(['ai_active','waiting_for_team','human_active','resolved']),message:z.string().min(1).max(300),ai_responses_suppressed:z.boolean()}).strict();
export const takeoverStateResultSchema = z.object({contract_version:z.literal('takeover-state-v1'),operation_id:z.string().uuid().nullable(),duplicate:z.boolean(),conversation_id:z.string().uuid(),takeover_state:takeoverStateSchema,state_version:z.number().int().nonnegative(),lifecycle_status:conversationLifecycleSchema,handling_mode:conversationHandlingSchema,handoff_status:z.enum(['none','requested','queued','assigned','cancelled','expired','completed']),assignment_id:z.string().uuid().nullable(),assigned_agent_profile_id:z.string().uuid().nullable(),snoozed_until:z.string().nullable(),transfer_pending:z.boolean(),reason_code:transitionReasonCodeSchema.nullable(),customer_status:customerHandlingStatusSchema}).strict();
export const takeoverTransitionRequestSchema = z.discriminatedUnion('action',[
  assignmentAcceptSchema.extend({action:z.literal('accept'),assignment_id:z.string().uuid()}).strict(),
  assignmentDeclineSchema.extend({action:z.literal('decline'),assignment_id:z.string().uuid()}).strict(),
  conversationSnoozeSchema.extend({action:z.literal('snooze'),conversation_id:z.string().uuid()}).strict(),
  conversationResumeSchema.extend({action:z.literal('resume'),conversation_id:z.string().uuid()}).strict(),
  conversationTransferSchema.extend({action:z.literal('transfer'),conversation_id:z.string().uuid()}).strict(),
  conversationResolveSchema.extend({action:z.literal('resolve'),conversation_id:z.string().uuid()}).strict(),
  conversationReopenSchema.extend({action:z.literal('reopen'),conversation_id:z.string().uuid()}).strict(),
  conversationHandbackSchema.extend({action:z.literal('return_to_ai'),conversation_id:z.string().uuid()}).strict(),
]);
export type TakeoverStateResult = z.infer<typeof takeoverStateResultSchema>;

export const deliveryStateSchema=z.enum(['pending','processing','delivered','retry_scheduled','permanently_failed','cancelled']);
export const safeDeliveryErrorCodeSchema=z.enum(['ADAPTER_UNAVAILABLE','TEMPORARY_PROVIDER_FAILURE','PERMANENT_PROVIDER_FAILURE','DELIVERY_TIMEOUT','INVALID_DESTINATION','CANCELLED']);
export const claimRequestSchema=z.object({operation_id:z.string().uuid()}).strict();
export const claimResultSchema=takeoverStateResultSchema.extend({contract_version:z.literal('takeover-state-v1')}).strict();
export const humanMessageRequestSchema=z.object({operation_id:z.string().uuid(),content:z.string().trim().min(1).max(2000)}).strict();
export const deliveryAttemptSchema=z.object({attempt_number:z.number().int().positive(),state:deliveryStateSchema,safe_error_code:safeDeliveryErrorCodeSchema.nullable(),provider_message_id:z.string().max(255).nullable(),started_at:z.string(),completed_at:z.string().nullable()}).strict();
export const humanMessageDeliverySchema=z.object({message_id:z.string().uuid(),state:deliveryStateSchema,attempt_count:z.number().int().nonnegative(),next_attempt_at:z.string().nullable(),provider_message_id:z.string().max(255).nullable(),safe_error_code:safeDeliveryErrorCodeSchema.nullable(),delivered_at:z.string().nullable(),failed_at:z.string().nullable(),attempts:z.array(deliveryAttemptSchema).max(10)}).strict();
export const humanMessageResultSchema=z.object({contract_version:z.literal('human-message-v1'),operation_id:z.string().uuid(),duplicate:z.boolean(),message:conversationMessageSchema,delivery:humanMessageDeliverySchema}).strict();
export const paginatedHumanMessageStatusSchema=z.object({items:z.array(humanMessageDeliverySchema).max(100),next_cursor:z.string().uuid().nullable()}).strict();
export const inboxActionResultSchema=z.discriminatedUnion('contract_version',[takeoverStateResultSchema,humanMessageResultSchema]);
export type HumanMessageResult=z.infer<typeof humanMessageResultSchema>;
export const supervisorActionSchema=z.enum(['assign','reassign','force_takeover','force_resolve','force_return_to_ai','recover','change_queue','change_priority','change_deadline']);
export const supervisorReasonCodeSchema=z.enum(['CUSTOMER_SAFETY','AGENT_UNAVAILABLE','MEMBERSHIP_CHANGED','QUEUE_CORRECTION','SLA_INTERVENTION','CUSTOMER_REQUEST','OPERATIONAL_RECOVERY','OTHER']);
export const supervisorConversationActionSchema=z.object({operation_id:z.string().uuid(),action:supervisorActionSchema,reason_code:supervisorReasonCodeSchema,audit_reason:z.string().trim().min(8).max(500),target_agent_profile_id:z.string().uuid().optional(),target_queue_id:z.string().uuid().optional(),priority:prioritySchema.optional(),deadline_at:z.coerce.date().nullable().optional()}).strict();
export const supervisorActionResultSchema=z.object({contract_version:z.literal('supervisor-action-v1'),operation_id:z.string().uuid(),duplicate:z.boolean(),conversation_id:z.string().uuid(),action:supervisorActionSchema,lifecycle_status:conversationLifecycleSchema,handling_mode:conversationHandlingSchema,takeover_state:takeoverStateSchema,assignment_id:z.string().uuid().nullable(),assigned_agent_profile_id:z.string().uuid().nullable(),queue_id:z.string().uuid().nullable(),priority:prioritySchema,deadline_at:z.string().nullable(),customer_safe_message:z.string().min(1).max(300)}).strict();
export type SupervisorConversationAction=z.infer<typeof supervisorConversationActionSchema>;export type SupervisorActionResult=z.infer<typeof supervisorActionResultSchema>;

export const inboxViewSchema = z.enum(['assigned_to_me','offered_to_me','unassigned','waiting','active','snoozed','resolved','archived']);
export const inboxSortSchema = z.enum(['priority','deadline','wait_time','last_message','created']);
export const inboxSortOrderSchema = z.enum(['asc','desc']);
export const inboxCursorSchema = z.string().min(8).max(1200).regex(/^[A-Za-z0-9_-]+$/);
const optionalCsvUuidSchema = z.string().max(400).transform(value=>value.split(',').filter(Boolean)).pipe(z.array(z.string().uuid()).max(20)).optional();
const optionalCsvTextSchema = z.string().max(500).transform(value=>value.split(',').filter(Boolean)).pipe(z.array(z.string().trim().min(1).max(60)).max(20)).optional();
export const inboxFiltersSchema = z.object({
  view:inboxViewSchema.default('waiting'), cursor:inboxCursorSchema.optional(), limit:z.coerce.number().int().min(1).max(50).default(25),
  sort:inboxSortSchema.default('priority'), order:inboxSortOrderSchema.default('desc'), assignee:optionalCsvUuidSchema, queue:optionalCsvUuidSchema,
  priority:z.string().max(80).transform(v=>v.split(',')).pipe(z.array(prioritySchema).max(4)).optional(),
  channel:z.string().max(80).transform(v=>v.split(',')).pipe(z.array(conversationChannelSchema).max(3)).optional(), locale:optionalCsvTextSchema,
  tag:optionalCsvUuidSchema, intent:optionalCsvTextSchema, sales_stage:optionalCsvTextSchema, handoff_reason:optionalCsvTextSchema,
  minimum_wait_seconds:z.coerce.number().int().min(0).max(2_592_000).optional(),
  lifecycle:z.string().max(80).transform(v=>v.split(',')).pipe(z.array(conversationLifecycleSchema).max(3)).optional(),
  takeover_state:z.string().max(160).transform(v=>v.split(',')).pipe(z.array(takeoverStateSchema).max(6)).optional(),
  handling_mode:z.string().max(60).transform(v=>v.split(',')).pipe(z.array(conversationHandlingSchema).max(2)).optional(),
  snoozed:z.enum(['yes','no']).optional(), customer:z.string().trim().min(1).max(120).optional(),
  from:z.coerce.date().optional(), to:z.coerce.date().optional(),
}).strict().refine(v=>!v.from||!v.to||v.from<=v.to,{message:'Invalid date range.',path:['to']});
export const safeCustomerIdentitySchema=z.object({display_name:z.string().max(255),locale:conversationLocaleSchema,redacted:z.boolean()}).strict();
export const inboxTagSummarySchema=z.object({id:z.string().uuid(),name:z.string().max(60),color:z.string().nullable()}).strict();
export const inboxSummaryRowSchema=z.object({
  conversation_id:z.string().uuid(),customer:safeCustomerIdentitySchema,channel:conversationChannelSchema,locale:conversationLocaleSchema,
  lifecycle_status:conversationLifecycleSchema,takeover_state:takeoverStateSchema,handling_mode:conversationHandlingSchema,queue:z.object({id:z.string().uuid(),name:z.string().max(120)}).nullable(),
  priority:prioritySchema,assignment_id:z.string().uuid().nullable(),assignment_status:z.string().max(20).nullable(),assignee:z.object({agent_profile_id:z.string().uuid(),display_name:z.string().max(255)}).nullable(),
  handoff_reason:z.string().max(50).nullable(),intent:z.string().max(40).nullable(),sales_stage:z.string().max(30).nullable(),queue_entered_at:z.string().nullable(),deadline_at:z.string().nullable(),
  wait_seconds:z.number().int().nonnegative(),last_message_at:z.string().nullable(),created_at:z.string(),tags:z.array(inboxTagSummarySchema).max(30),snoozed_until:z.string().nullable(),metadata_only:z.boolean(),
}).strict();
export const paginatedInboxResponseSchema=z.object({items:z.array(inboxSummaryRowSchema).max(50),next_cursor:inboxCursorSchema.nullable()}).strict();
export const assignmentHistorySummarySchema=z.object({id:z.string().uuid(),queue_name:z.string().max(120),assignee_name:z.string().max(255),status:z.string().max(20),offered_at:z.string(),accepted_at:z.string().nullable(),ended_at:z.string().nullable()}).strict();
export const handoffHistorySummarySchema=z.object({id:z.string().uuid(),queue_name:z.string().max(120),status:z.string().max(20),reason_code:z.string().max(50),requested_at:z.string(),deadline_at:z.string().nullable()}).strict();
export const roleRedactedDiagnosticsSchema=z.object({generation_status:z.string().max(20),state_version:z.number().int().nonnegative(),retention_expires_at:z.string(),deletion_requested_at:z.string().nullable()}).strict();
export const workspaceNoteSchema=z.object({id:z.string().uuid(),content:z.string().max(4000),author_name:z.string().max(255).nullable(),created_at:z.string()}).strict();
export const workspaceDetailSchema=z.object({
  conversation:inboxSummaryRowSchema,customer_status:customerHandlingStatusSchema,current_assignment:assignmentHistorySummarySchema.nullable(),assignments:z.array(assignmentHistorySummarySchema).max(100),handoffs:z.array(handoffHistorySummarySchema).max(100),
  rolling_summary:rollingSummarySchema.nullable(),handback_summary:z.string().max(1200).nullable(),next_action:z.string().max(40).nullable(),collected_details:z.record(z.string(),z.unknown()),notes:z.array(workspaceNoteSchema).max(100),diagnostics:roleRedactedDiagnosticsSchema,
  permissions:z.object({transcript:z.boolean(),notes:z.boolean(),mutate:z.boolean(),offer_actions:z.boolean(),claim:z.boolean(),human_reply:z.boolean(),supervisor:z.boolean()}).strict(),
}).strict();
export type InboxFilters=z.infer<typeof inboxFiltersSchema>;export type InboxSummaryRow=z.infer<typeof inboxSummaryRowSchema>;export type WorkspaceDetail=z.infer<typeof workspaceDetailSchema>;

export type RollingSummary = z.infer<typeof rollingSummarySchema>;

export const handoffTriggerTypeSchema = z.enum(['explicit_request','low_confidence','no_evidence','retrieval_failure','generation_failure','complaint','sensitive_action','manual']);
export const handoffReasonCodeSchema = z.enum(['CUSTOMER_REQUESTED_HANDOFF','REPEATED_LOW_CONFIDENCE','REPEATED_NO_EVIDENCE','REPEATED_RETRIEVAL_FAILURE','REPEATED_GENERATION_FAILURE','COMPLAINT_ESCALATION','SENSITIVE_ACTION','MANUAL_STAFF_REQUEST']);
export const handoffPolicySchema = z.object({ version:z.number().int().positive(), enabled_triggers:z.array(handoffTriggerTypeSchema).max(8), confidence_threshold:z.number().min(0.5).max(0.99), repeated_low_confidence_threshold:z.number().int().min(2).max(10), no_evidence_threshold:z.number().int().min(2).max(10), retrieval_failure_threshold:z.number().int().min(2).max(10), generation_failure_threshold:z.number().int().min(2).max(10), complaint_escalation:z.enum(['disabled','after_signal','immediate']), sensitive_action_categories:z.array(z.enum(['refunds','payment_disputes','account_changes','privacy_legal','destructive_actions','policy_exceptions'])).max(6), default_queue_id:z.string().uuid().nullable(), channel_queue_overrides:z.record(z.string(),z.string().uuid()).default({}), language_queue_overrides:z.record(z.string(),z.string().uuid()).default({}), customer_wording:z.object({available:z.string().max(300),unavailable:z.string().max(300),no_queue:z.string().max(300)}).strict(), cancellation_enabled:z.boolean(), cooldown_seconds:z.number().int().min(0).max(86400), repeat_suppression_seconds:z.number().int().min(0).max(86400) }).strict();
export type HandoffPolicy = z.infer<typeof handoffPolicySchema>;
export const availabilitySummarySchema = z.object({ available:z.boolean(), eligible_agent_count:z.number().int().nonnegative(), requested:z.boolean(), assigned:z.literal(false) }).strict();
export const handoffDecisionSchema = z.object({ policy_version:z.number().int().positive(), requested:z.boolean(), trigger_type:handoffTriggerTypeSchema.nullable(), reason_code:handoffReasonCodeSchema.nullable(), threshold:z.number().int().nullable(), current_count:z.number().int().nonnegative().nullable(), queue_id:z.string().uuid().nullable(), availability:availabilitySummarySchema, request_id:z.string().uuid().nullable(), request_status:z.string().nullable(), customer_safe_message:z.string().max(300), assigned:z.literal(false), takeover:z.literal(false) }).strict();
export type ConversationChannel = z.infer<typeof conversationChannelSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
