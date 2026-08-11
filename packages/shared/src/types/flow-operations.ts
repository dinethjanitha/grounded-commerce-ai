import { z } from 'zod';
import { routingResultSchema, takeoverStateResultSchema, supervisorActionResultSchema } from './conversation.js';

export const flowOperationNameSchema=z.enum([
  'handoff.check_availability','handoff.request','handoff.route_to_queue','handoff.assign_agent',
  'handoff.wait_in_queue','handoff.human_takeover','handoff.return_to_ai',
]);
export const flowOperationVersionSchema=z.literal(1);
const conversationInput=z.object({conversation_id:z.string().uuid(),operation_id:z.string().uuid()}).strict();
export const flowCheckAvailabilityInputSchema=conversationInput;
export const flowRequestInputSchema=conversationInput.extend({trigger:z.enum(['explicit_request','complaint','sensitive_action','manual']).default('manual')}).strict();
export const flowRouteInputSchema=conversationInput;
export const flowAssignAgentInputSchema=conversationInput.extend({target_agent_profile_id:z.string().uuid(),audit_reason:z.string().trim().min(8).max(500)}).strict();
export const flowWaitInQueueInputSchema=conversationInput;
export const flowHumanTakeoverInputSchema=z.object({assignment_id:z.string().uuid(),operation_id:z.string().uuid()}).strict();
export const flowReturnToAiInputSchema=conversationInput.extend({summary:z.string().trim().min(1).max(1200).optional(),audit_reason:z.string().trim().min(8).max(500).optional()}).strict();
export const flowAvailabilityOutputSchema=z.object({available:z.boolean(),eligible_agent_count:z.number().int().nonnegative(),queue_id:z.string().uuid().nullable()}).strict();
export const flowRequestOutputSchema=z.object({requested:z.boolean(),request_id:z.string().uuid().nullable(),queue_id:z.string().uuid().nullable(),status:z.string().max(20).nullable(),customer_safe_message:z.string().max(300)}).strict();
export const flowWaitOutputSchema=z.object({conversation_id:z.string().uuid(),request_id:z.string().uuid().nullable(),queue_id:z.string().uuid().nullable(),state:z.enum(['not_requested','requested','queued','offered','assigned','completed','cancelled']),position:z.number().int().positive().nullable(),non_blocking:z.literal(true)}).strict();
export const flowMutationOutputSchema=z.union([routingResultSchema,takeoverStateResultSchema,supervisorActionResultSchema]);
export const flowOperationErrorCodeSchema=z.enum(['UNKNOWN_OPERATION','VERSION_MISMATCH','VALIDATION_FAILED','NOT_AUTHORIZED','NOT_FOUND','CONFLICT','TIMEOUT','CANCELLED','FAILED']);
export const flowOperationAuditSchema=z.object({operation_id:z.string().uuid(),request_id:z.string().max(120),actor_user_id:z.string().uuid(),actor_role:z.enum(['owner','admin','agent','viewer']),authorized:z.boolean(),idempotent:z.boolean(),retention:z.literal('conversation')}).strict();
export const flowOperationResultSchema=z.object({name:flowOperationNameSchema.nullable(),version:flowOperationVersionSchema,status:z.enum(['completed','denied','failed','timeout','cancelled']),output:z.unknown().nullable(),error_code:flowOperationErrorCodeSchema.nullable(),audit:flowOperationAuditSchema}).strict();
export type FlowOperationName=z.infer<typeof flowOperationNameSchema>;
export type FlowOperationResult=z.infer<typeof flowOperationResultSchema>;
