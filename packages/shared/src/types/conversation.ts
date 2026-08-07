import { z } from 'zod';
import { citationSchema, groundedStateSchema, productCardSchema } from './grounded.js';

export const conversationChannelSchema = z.enum(['playground', 'web', 'whatsapp']);
export const conversationLifecycleSchema = z.enum(['open', 'resolved', 'archived']);
export const conversationHandlingSchema = z.enum(['bot_active', 'human_takeover']);
export const conversationProgressSchema = z.enum(['accepted', 'retrieving', 'reranking', 'generating', 'completed', 'failed']);
export const conversationRoleSchema = z.enum(['customer', 'assistant', 'human', 'system_event']);
export const conversationLocaleSchema = z.string().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/);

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
export const conversationUpdateSchema = z.object({
  lifecycle_status: conversationLifecycleSchema.optional(), handling_mode: conversationHandlingSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one state field is required.');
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

export type RollingSummary = z.infer<typeof rollingSummarySchema>;
export type ConversationChannel = z.infer<typeof conversationChannelSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
