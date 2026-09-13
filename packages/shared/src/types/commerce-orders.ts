import { z } from 'zod';

// Order Status Enum & Schema
export const orderStatusSchema = z.enum([
  'draft',
  'pending_payment',
  'payment_review',
  'payment_verified',
  'confirmed',
  'dispatched',
  'delivered',
  'cancelled',
  'rejected',
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const paymentMethodSchema = z.enum(['cod', 'bank_transfer', 'online']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const paymentRailSchema = z.enum(['bank_transfer', 'card', 'koko', 'mintpay', 'cash']);
export type PaymentRail = z.infer<typeof paymentRailSchema>;

export const slipVerificationStatusSchema = z.enum([
  'unprocessed',
  'extracted',
  'needs_review',
  'verified',
  'rejected',
  'duplicate_reference',
  'unmatched_beneficiary',
  'mismatched_amount',
]);
export type SlipVerificationStatus = z.infer<typeof slipVerificationStatusSchema>;

export const mediaTypeSchema = z.enum(['image', 'audio', 'document']);
export type MediaType = z.infer<typeof mediaTypeSchema>;

export const mediaProcessingStatusSchema = z.enum(['queued', 'processing', 'completed', 'failed']);
export type MediaProcessingStatus = z.infer<typeof mediaProcessingStatusSchema>;

// Order Item
export const commerceOrderItemSchema = z.object({
  product_id: z.string().uuid().optional(),
  sku: z.string().min(1).max(100),
  name: z.string().min(1).max(255),
  price: z.coerce.number().min(0),
  quantity: z.coerce.number().int().min(1),
  total: z.coerce.number().min(0),
});
export type CommerceOrderItem = z.infer<typeof commerceOrderItemSchema>;

// Commerce Order DTO
export const commerceOrderSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  customer_id: z.string().uuid().nullable().optional(),
  order_number: z.string().min(1).max(64),
  status: orderStatusSchema,
  payment_method: paymentMethodSchema,
  subtotal: z.coerce.number().min(0),
  delivery_fee: z.coerce.number().min(0),
  total_amount: z.coerce.number().min(0),
  currency: z.string().min(1).max(8).default('LKR'),
  shipping_name: z.string().max(128).nullable().optional(),
  shipping_phone: z.string().max(32).nullable().optional(),
  shipping_address: z.string().max(500).nullable().optional(),
  shipping_city: z.string().max(128).nullable().optional(),
  shipping_district: z.string().max(128).nullable().optional(),
  items: z.array(commerceOrderItemSchema).default([]),
  metadata: z.record(z.unknown()).default({}),
  created_at: z.string(),
  updated_at: z.string(),
});
export type CommerceOrder = z.infer<typeof commerceOrderSchema>;

export const createCommerceOrderSchema = z.object({
  conversation_id: z.string().uuid(),
  customer_id: z.string().uuid().nullable().optional(),
  payment_method: paymentMethodSchema.default('bank_transfer'),
  subtotal: z.coerce.number().min(0),
  delivery_fee: z.coerce.number().min(0).default(0),
  total_amount: z.coerce.number().min(0),
  currency: z.string().min(1).max(8).default('LKR'),
  shipping_name: z.string().max(128).nullable().optional(),
  shipping_phone: z.string().max(32).nullable().optional(),
  shipping_address: z.string().max(500).nullable().optional(),
  shipping_city: z.string().max(128).nullable().optional(),
  shipping_district: z.string().max(128).nullable().optional(),
  items: z.array(commerceOrderItemSchema).min(1),
  metadata: z.record(z.unknown()).optional(),
});
export type CreateCommerceOrderDto = z.infer<typeof createCommerceOrderSchema>;

// Tenant Bank Account DTO
export const tenantBankAccountSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  bank_name: z.string().min(1).max(128),
  account_number: z.string().min(1).max(64),
  account_name: z.string().min(1).max(255),
  branch_name: z.string().max(128).nullable().optional(),
  is_active: z.boolean().default(true),
  created_at: z.string(),
  updated_at: z.string(),
});
export type TenantBankAccount = z.infer<typeof tenantBankAccountSchema>;

export const createTenantBankAccountSchema = z.object({
  bank_name: z.string().min(1).max(128),
  account_number: z.string().min(1).max(64),
  account_name: z.string().min(1).max(255),
  branch_name: z.string().max(128).nullable().optional(),
  is_active: z.boolean().default(true),
});
export type CreateTenantBankAccountDto = z.infer<typeof createTenantBankAccountSchema>;

// Conversation Media Attachment DTO
export const conversationMediaAttachmentSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  message_id: z.string().uuid().nullable().optional(),
  media_type: mediaTypeSchema,
  mime_type: z.string().max(128),
  file_size: z.number().int().min(0),
  whatsapp_media_id: z.string().max(128),
  storage_path: z.string().nullable().optional(),
  transcription: z.string().nullable().optional(),
  extracted_data: z.record(z.unknown()).default({}),
  processing_status: mediaProcessingStatusSchema.default('queued'),
  created_at: z.string(),
});
export type ConversationMediaAttachment = z.infer<typeof conversationMediaAttachmentSchema>;

// Bank Slip Verification DTO
export const bankSlipVerificationSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  order_id: z.string().uuid().nullable().optional(),
  media_attachment_id: z.string().uuid(),
  payment_rail: paymentRailSchema.default('bank_transfer'),
  bank_name: z.string().max(128),
  transaction_reference: z.string().max(128),
  recipient_account_masked: z.string().max(64).nullable().optional(),
  amount: z.coerce.number().min(0),
  currency: z.string().max(8).default('LKR'),
  transferred_at: z.string().nullable().optional(),
  verification_status: slipVerificationStatusSchema,
  confidence: z.coerce.number().min(0).max(1).default(1.0),
  raw_ocr_redacted: z.record(z.unknown()).default({}),
  reviewed_by: z.string().uuid().nullable().optional(),
  reviewed_at: z.string().nullable().optional(),
  review_notes: z.string().nullable().optional(),
  created_at: z.string(),
});
export type BankSlipVerification = z.infer<typeof bankSlipVerificationSchema>;

// Media Processing Job DTO
export const mediaProcessingJobSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  media_attachment_id: z.string().uuid(),
  job_type: z.enum(['audio_transcription', 'product_vision', 'slip_verification']),
  status: mediaProcessingStatusSchema,
  attempts: z.number().int().default(0),
  max_attempts: z.number().int().default(3),
  error_details: z.record(z.unknown()).nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type MediaProcessingJob = z.infer<typeof mediaProcessingJobSchema>;

// Deterministic Order State Machine Transitions
const VALID_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ['pending_payment', 'cancelled'],
  pending_payment: ['payment_review', 'confirmed', 'cancelled'], // 'confirmed' directly allowed for COD
  payment_review: ['payment_verified', 'rejected', 'cancelled'],
  rejected: ['payment_review', 'cancelled'], // Allows customer to re-upload a replacement slip
  payment_verified: ['confirmed', 'cancelled'],
  confirmed: ['dispatched', 'cancelled'],
  dispatched: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function isValidOrderStateTransition(current: OrderStatus, target: OrderStatus): boolean {
  if (current === target) return true; // Idempotent same-state check
  const allowed = VALID_ORDER_TRANSITIONS[current];
  return allowed ? allowed.includes(target) : false;
}

export function assertValidOrderStateTransition(current: OrderStatus, target: OrderStatus): void {
  if (!isValidOrderStateTransition(current, target)) {
    throw new Error(`INVALID_ORDER_STATE_TRANSITION: Cannot transition order from '${current}' to '${target}'.`);
  }
}
