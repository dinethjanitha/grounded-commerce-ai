import { z } from 'zod';

export const realtimeEventTypeSchema = z.enum([
  'customer_message_persisted','human_message_persisted','delivery_state_changed',
  'queue_changed','assignment_offered','assignment_accepted','assignment_declined',
  'conversation_claimed','conversation_reassigned','takeover_started','conversation_transferred',
  'conversation_snoozed','conversation_resumed','conversation_resolved','conversation_reopened',
  'returned_to_ai','supervisor_action','presence_changed','notification_created',
]);
export const realtimeEntityTypeSchema = z.enum(['conversation','message','assignment','delivery','agent','notification']);
export const realtimeReasonSchema = z.string().regex(/^[A-Z0-9_]{1,60}$/).nullable();
export const realtimeEnvelopeSchema = z.object({
  contract_version:z.literal('realtime-v1'),event_id:z.string().uuid(),event_type:realtimeEventTypeSchema,
  entity_type:realtimeEntityTypeSchema,entity_id:z.string().uuid(),conversation_id:z.string().uuid().nullable(),
  cursor:z.number().int().nonnegative(),version:z.number().int().nonnegative(),occurred_at:z.string().datetime(),
  reason_code:realtimeReasonSchema,status_code:realtimeReasonSchema,
}).strict();
export type RealtimeEnvelope=z.infer<typeof realtimeEnvelopeSchema>;

export const realtimeTicketResponseSchema=z.object({
  contract_version:z.literal('realtime-ticket-v1'),ticket:z.string().min(32).max(160),expires_at:z.string().datetime(),websocket_url:z.string().url(),
}).strict();
export const realtimeClientMessageSchema=z.discriminatedUnion('type',[
  z.object({type:z.literal('subscribe'),conversation_id:z.string().uuid()}).strict(),
  z.object({type:z.literal('unsubscribe'),conversation_id:z.string().uuid()}).strict(),
  z.object({type:z.literal('reconcile'),cursor:z.number().int().nonnegative().optional()}).strict(),
]);
export const realtimeServerMessageSchema=z.discriminatedUnion('type',[
  z.object({type:z.literal('ready'),cursor:z.number().int().nonnegative(),heartbeat_seconds:z.number().int().positive(),reconcile:z.literal(true)}).strict(),
  z.object({type:z.literal('event'),event:realtimeEnvelopeSchema,reconcile:z.boolean()}).strict(),
  z.object({type:z.literal('status'),status:z.enum(['connected','degraded']),reason_code:realtimeReasonSchema,reconcile:z.boolean()}).strict(),
]);

export const dashboardNotificationSchema=z.object({
  id:z.string().uuid(),event_id:z.string().uuid(),kind:realtimeEventTypeSchema,conversation_id:z.string().uuid().nullable(),
  title:z.string().min(1).max(120),message:z.string().min(1).max(240),created_at:z.string().datetime(),read_at:z.string().datetime().nullable(),
}).strict();
export const dashboardNotificationListSchema=z.object({items:z.array(dashboardNotificationSchema).max(50),unread_count:z.number().int().nonnegative(),next_cursor:z.string().uuid().nullable()}).strict();
export type DashboardNotification=z.infer<typeof dashboardNotificationSchema>;
export type DashboardNotificationList=z.infer<typeof dashboardNotificationListSchema>;
