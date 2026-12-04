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
  idempotency_key: z.string().min(8).max(200).optional(),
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

// -----------------------------------------------------------------
// Tenant Commerce Checkout Settings DTO
// -----------------------------------------------------------------
export const customCheckoutFieldSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(128),
  type: z.enum(['text', 'number', 'select', 'date']),
  options: z.array(z.string()).optional(),
  required: z.boolean().default(false),
  placeholder: z.string().max(128).optional(),
});
export type CustomCheckoutField = z.infer<typeof customCheckoutFieldSchema>;

export const tenantCommerceSettingsSchema = z.object({
  tenant_id: z.string().uuid(),
  currency: z.string().length(3).default('LKR'),
  enabled_payment_methods: z.array(z.enum(['bank_transfer', 'cod', 'online'])).default(['bank_transfer', 'cod']),
  required_checkout_fields: z.array(z.string()).default(['customer_name', 'shipping_address', 'shipping_city', 'shipping_phone']),
  custom_checkout_fields: z.array(customCheckoutFieldSchema).default([]),
  delivery_fee_colombo: z.coerce.number().min(0).default(250),
  delivery_fee_outstation: z.coerce.number().min(0).default(350),
  free_delivery_threshold: z.coerce.number().min(0).nullable().optional(),
  delivery_coverage: z.enum(['islandwide', 'colombo_only', 'custom']).default('islandwide'),
  high_value_threshold: z.coerce.number().min(0).default(25000),
  special_instructions: z.string().max(2000).nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type TenantCommerceSettings = z.infer<typeof tenantCommerceSettingsSchema>;

export const updateTenantCommerceSettingsSchema = z.object({
  currency: z.string().length(3).optional(),
  enabled_payment_methods: z.array(z.enum(['bank_transfer', 'cod', 'online'])).optional(),
  required_checkout_fields: z.array(z.string()).optional(),
  custom_checkout_fields: z.array(customCheckoutFieldSchema).optional(),
  delivery_fee_colombo: z.coerce.number().min(0).optional(),
  delivery_fee_outstation: z.coerce.number().min(0).optional(),
  free_delivery_threshold: z.coerce.number().min(0).nullable().optional(),
  delivery_coverage: z.enum(['islandwide', 'colombo_only', 'custom']).optional(),
  high_value_threshold: z.coerce.number().min(0).optional(),
  special_instructions: z.string().max(2000).nullable().optional(),
});
export type UpdateTenantCommerceSettingsDto = z.infer<typeof updateTenantCommerceSettingsSchema>;

// -----------------------------------------------------------------
// Tenant Media Asset DTO
// -----------------------------------------------------------------
export const tenantMediaAssetSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  file_name: z.string().min(1).max(255),
  file_size_bytes: z.coerce.number().int().min(0),
  mime_type: z.string().min(1).max(100),
  storage_path: z.string().min(1),
  public_url: z.string().min(1),
  asset_kind: z.enum(['product', 'faq', 'document', 'general']).default('product'),
  metadata: z.record(z.unknown()).default({}),
  created_at: z.string(),
});
export type TenantMediaAsset = z.infer<typeof tenantMediaAssetSchema>;

// -----------------------------------------------------------------
// Product Management DTOs
// -----------------------------------------------------------------
export const createProductSchema = z.object({
  name: z.string().trim().min(1).max(255),
  sku: z.string().trim().min(1).max(100),
  brand: z.string().trim().max(100).optional().nullable(),
  price: z.coerce.number().min(0),
  sale_price: z.coerce.number().min(0).optional().nullable(),
  currency: z.string().length(3).default('LKR'),
  stock_quantity: z.coerce.number().int().min(0).default(0),
  availability: z.enum(['in_stock', 'out_of_stock', 'low_stock', 'preorder']).default('in_stock'),
  category: z.string().trim().max(100).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  image_url: z.string().trim().optional().nullable(),
  media_asset_id: z.string().uuid().optional().nullable(),
  product_url: z.string().trim().url().optional().nullable(),
  tags: z.array(z.string()).default([]),
});
export type CreateProductDto = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema.partial();
export type UpdateProductDto = z.infer<typeof updateProductSchema>;

// -----------------------------------------------------------------
// Conversational Checkout Slot State DTO
// -----------------------------------------------------------------
export const checkoutSlotStateSchema = z.object({
  stage: z.enum(['item_selection', 'collecting_details', 'payment_selection', 'order_created', 'completed', 'cancelled']),
  active_product: z.object({
    knowledge_item_id: z.string(),
    name: z.string(),
    sku: z.string().nullable().optional(),
    price: z.number(),
    currency: z.string(),
  }).nullable().optional(),
  quantity: z.number().int().min(1).default(1),
  customer_name: z.string().nullable().optional(),
  shipping_address: z.string().nullable().optional(),
  shipping_city: z.string().nullable().optional(),
  shipping_district: z.string().nullable().optional(),
  shipping_phone: z.string().nullable().optional(),
  custom_values: z.record(z.unknown()).default({}),
  payment_method: paymentMethodSchema.nullable().optional(),
  subtotal: z.number().optional(),
  delivery_fee: z.number().optional(),
  total_amount: z.number().optional(),
  created_order_id: z.string().uuid().nullable().optional(),
  order_number: z.string().nullable().optional(),
  missing_fields: z.array(z.string()).default([]),
});
export type CheckoutSlotState = z.infer<typeof checkoutSlotStateSchema>;
