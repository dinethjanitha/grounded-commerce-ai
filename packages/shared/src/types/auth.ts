import { z } from 'zod';

/**
 * Tenant Registration Request DTO Schema
 */
export const registerTenantSchema = z.object({
  company_name: z.string().trim().min(2, 'Company name must be at least 2 characters'),
  domain: z.string().trim().toLowerCase().regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'Domain must be a valid hostname'
  ),
  vertical: z.enum(['ecommerce', 'hospitality', 'services']).default('ecommerce'),
  full_name: z.string().trim().min(2, 'Full name is required'),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string()
    .min(12, 'Password must be at least 12 characters')
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
});

export type RegisterTenantDto = z.infer<typeof registerTenantSchema>;

/**
 * User Login Request DTO Schema
 */
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export type LoginDto = z.infer<typeof loginSchema>;

/**
 * Google OAuth 1-Click Login Request DTO Schema
 */
export const googleAuthSchema = z.object({
  id_token: z.string().min(1, 'Google ID Token is required'),
});

export type GoogleAuthDto = z.infer<typeof googleAuthSchema>;

/**
 * Create API Key Request DTO Schema
 */
export const createApiKeySchema = z.object({
  name: z.string().trim().min(2, 'Key name is required').max(100),
  permissions: z.array(
    z.enum(['chat:read', 'chat:write', 'config:read'])
  ).min(1).default(['chat:write', 'config:read']),
  expires_in_days: z.number().int().min(1).max(365).default(365),
});

export type CreateApiKeyDto = z.infer<typeof createApiKeySchema>;

export const apiKeyIdSchema = z.string().uuid('API key ID must be a valid UUID');

export const refreshTokenSchema = z.object({
  refresh_token: z.string().min(1, 'Refresh token is required'),
});

export type RefreshTokenDto = z.infer<typeof refreshTokenSchema>;

export const tenantUpdateSchema = z.object({
  name: z.string().trim().min(2).max(255).optional(),
  domain: z.string().trim().toLowerCase().regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'Domain must be a valid hostname'
  ).optional(),
  vertical: z.enum(['ecommerce', 'hospitality', 'services']).optional(),
  settings: z.record(z.unknown()).optional(),
  custom_branding: z.record(z.unknown()).optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');
export type TenantUpdateDto = z.infer<typeof tenantUpdateSchema>;

export const knowledgeKindSchema = z.enum(['product', 'faq', 'policy', 'article']);
export const knowledgeStatusSchema = z.enum(['draft', 'published', 'archived']);
export const knowledgeIdSchema = z.string().uuid('Knowledge item ID must be a valid UUID');
export const bulkPublishKnowledgeSchema = z.object({
  item_ids: z.array(knowledgeIdSchema).min(1, 'Select at least one knowledge item.').max(100, 'Publish at most 100 knowledge items at once.'),
}).refine((value) => new Set(value.item_ids).size === value.item_ids.length, 'Knowledge item IDs must be unique.');
export type BulkPublishKnowledgeDto = z.infer<typeof bulkPublishKnowledgeSchema>;

const knowledgeTitle = z.string().trim().min(2, 'A knowledge title is required.').max(255);
const knowledgeContent = z.string().trim().min(1, 'Knowledge content is required.').max(500_000);

export const createKnowledgeItemSchema = z.object({
  kind: knowledgeKindSchema,
  title: knowledgeTitle,
  content: knowledgeContent,
  language: z.string().trim().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/, 'Use a valid language code.').default('en'),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  structured_data: z.record(z.unknown()).default({}),
});
export type CreateKnowledgeItemDto = z.infer<typeof createKnowledgeItemSchema>;

export const updateKnowledgeItemSchema = createKnowledgeItemSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  'At least one knowledge field must be provided.'
);
export type UpdateKnowledgeItemDto = z.infer<typeof updateKnowledgeItemSchema>;

export const knowledgeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(255).default(''),
  kind: knowledgeKindSchema.optional(),
  status: knowledgeStatusSchema.optional(),
});

export const documentUploadInitSchema = z.object({
  filename: z.string().trim().min(1).max(255).refine((v) => !/[\\/\0]/.test(v), 'Filename contains an invalid path character.'),
  mime_type: z.string().trim().toLowerCase().min(1).max(120),
  size_bytes: z.coerce.number().int().positive().max(52428800),
  checksum_sha256: z.string().regex(/^[a-f0-9]{64}$/, 'Checksum must be a SHA-256 hex digest.'),
  import_kind: z.enum(['catalog', 'faq', 'document']).default('catalog'),
});
export type DocumentUploadInitDto = z.infer<typeof documentUploadInitSchema>;
export const documentIdSchema = z.string().uuid('Document ID must be a valid UUID');
export const documentUploadCompleteSchema = z.object({ document_id: documentIdSchema });
export type KnowledgeListQuery = z.infer<typeof knowledgeListQuerySchema>;

export const catalogFieldSchema = z.enum([
  'name', 'sku', 'brand', 'price', 'sale_price', 'currency', 'stock_quantity', 'availability',
  'description', 'category', 'image_url', 'product_url',
]);
export const catalogImportIdSchema = z.string().uuid('Catalog import ID must be a valid UUID');
export const catalogRowIdSchema = z.string().uuid('Catalog row ID must be a valid UUID');
export const catalogImportListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['awaiting_review', 'confirmed', 'cancelled', 'failed']).optional()),
});
export const catalogRowsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  status: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['valid', 'warning', 'rejected']).optional()),
});
export const catalogMappingUpdateSchema = z.object({
  column_mapping: z.record(z.string().trim().min(1).max(255), catalogFieldSchema.nullable()),
}).superRefine((value, context) => {
  const targets = Object.values(value.column_mapping).filter(Boolean);
  if (new Set(targets).size !== targets.length) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Each product field can be mapped only once.' });
  if (!targets.includes('name')) context.addIssue({ code: z.ZodIssueCode.custom, message: 'A product name mapping is required.' });
});
export const catalogCorrectionSchema = z.object({
  values: z.object({
    name: z.string().trim().max(500).optional(),
    sku: z.string().trim().max(120).optional(),
    brand: z.string().trim().max(200).optional(),
    price: z.string().trim().max(100).optional(),
    sale_price: z.string().trim().max(100).optional(),
    currency: z.string().trim().max(10).optional(),
    stock_quantity: z.union([z.string().trim().max(30), z.number().int().nonnegative()]).optional(),
    availability: z.string().trim().max(100).optional(),
    description: z.string().trim().max(20_000).optional(),
    category: z.string().trim().max(200).optional(),
    image_url: z.string().trim().max(2_000).optional(),
    product_url: z.string().trim().max(2_000).optional(),
  }).refine((value) => Object.keys(value).length > 0, 'At least one correction is required.'),
});
export type CatalogMappingUpdateDto = z.infer<typeof catalogMappingUpdateSchema>;
export type CatalogCorrectionDto = z.infer<typeof catalogCorrectionSchema>;

export const faqFieldSchema = z.enum(['question', 'answer', 'category', 'tags']);
export const faqImportIdSchema = z.string().uuid('FAQ import ID must be a valid UUID');
export const faqPairIdSchema = z.string().uuid('FAQ pair ID must be a valid UUID');
export const faqImportListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['awaiting_review', 'confirmed', 'cancelled', 'failed']).optional()),
});
export const faqPairsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  status: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['valid', 'warning', 'rejected']).optional()),
  flag: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['duplicate', 'conflict']).optional()),
  search: z.preprocess((value) => value === '' ? undefined : value,
    z.string().trim().max(200).optional()),
});
export const faqMappingUpdateSchema = z.object({
  column_mapping: z.record(z.string().trim().min(1).max(255), faqFieldSchema.nullable()),
}).superRefine((value, context) => {
  const targets = Object.values(value.column_mapping).filter(Boolean);
  if (new Set(targets).size !== targets.length) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Each FAQ field can be mapped only once.' });
  if (!targets.includes('question')) context.addIssue({ code: z.ZodIssueCode.custom, message: 'A question mapping is required.' });
  if (!targets.includes('answer')) context.addIssue({ code: z.ZodIssueCode.custom, message: 'An answer mapping is required.' });
});
export const faqCorrectionSchema = z.object({
  values: z.object({
    question: z.string().trim().max(2_000).optional(),
    answer: z.string().trim().max(20_000).optional(),
    category: z.string().trim().max(100).optional(),
    tags: z.union([z.string().trim().max(500), z.array(z.string().trim().max(40))]).optional(),
  }).refine((value) => Object.keys(value).length > 0, 'At least one correction is required.'),
});
export type FaqMappingUpdateDto = z.infer<typeof faqMappingUpdateSchema>;
export type FaqCorrectionDto = z.infer<typeof faqCorrectionSchema>;
export const faqDecisionSchema = z.object({ decision: z.enum(['include', 'exclude']) });
export type FaqDecisionDto = z.infer<typeof faqDecisionSchema>;

export const documentImportIdSchema = z.string().uuid('Document import ID must be a valid UUID');
export const documentChunkIdSchema = z.string().uuid('Document chunk ID must be a valid UUID');
export const documentJobIdSchema = z.string().uuid('Document job ID must be a valid UUID');
export const documentImportListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['awaiting_review', 'confirmed', 'cancelled', 'failed']).optional()),
});
export const documentChunksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.preprocess((value) => value === '' ? undefined : value,
    z.enum(['valid', 'warning', 'rejected']).optional()),
  heading: z.preprocess((value) => value === '' ? undefined : value, z.string().trim().max(500).optional()),
  search: z.preprocess((value) => value === '' ? undefined : value, z.string().trim().max(200).optional()),
});
export const documentMetadataUpdateSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  knowledge_kind: z.enum(['article', 'policy']).optional(),
  language: z.string().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one metadata field is required.');
export const documentChunkCorrectionSchema = z.object({
  content: z.string().trim().min(1).max(1_800),
});
export const documentChunkDecisionSchema = z.object({ decision: z.enum(['include', 'exclude']) });
export type DocumentMetadataUpdateDto = z.infer<typeof documentMetadataUpdateSchema>;
export type DocumentChunkCorrectionDto = z.infer<typeof documentChunkCorrectionSchema>;

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(255).default(''),
});
export type PaginationDto = z.infer<typeof paginationSchema>;

export const invitationIdSchema = z.string().uuid('Invitation ID must be a valid UUID');
export const memberIdSchema = z.string().uuid('Member ID must be a valid UUID');
export const tenantIdSchema = z.string().uuid('Tenant ID must be a valid UUID');

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(['admin', 'agent', 'viewer']),
  expires_in_hours: z.number().int().min(1).max(168).default(72),
});
export type CreateInvitationDto = z.infer<typeof createInvitationSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().min(32),
  full_name: z.string().trim().min(2).max(255),
  password: z.string().min(12).regex(/[A-Za-z]/).regex(/[0-9]/),
});
export type AcceptInvitationDto = z.infer<typeof acceptInvitationSchema>;

export const updateMemberSchema = z.object({
  role: z.enum(['owner', 'admin', 'agent', 'viewer']).optional(),
  is_active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');
export type UpdateMemberDto = z.infer<typeof updateMemberSchema>;

export const agentPresenceSchema = z.enum(['available', 'busy', 'away', 'offline']);
export const agentChannelSchema = z.enum(['web', 'whatsapp', 'email', 'phone']);
export const agentProfileUpdateSchema = z.object({
  assignment_enabled: z.boolean().optional(),
  supported_languages: z.array(z.string().trim().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/)).max(20).optional(),
  supported_channels: z.array(agentChannelSchema).max(10).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  departments: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  working_hours: z.record(z.unknown()).optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  max_concurrent_conversations: z.coerce.number().int().min(1).max(100).optional(),
}).refine((v) => Object.keys(v).length > 0, 'At least one profile field must be provided.');
export type AgentProfileUpdateDto = z.infer<typeof agentProfileUpdateSchema>;
export const agentPresenceUpdateSchema = z.object({
  presence: agentPresenceSchema,
  reason: z.string().trim().max(500).nullable().optional(),
});
export type AgentPresenceUpdateDto = z.infer<typeof agentPresenceUpdateSchema>;
export const agentListQuerySchema = paginationSchema.extend({
  presence: agentPresenceSchema.optional(),
  eligible_only: z.coerce.boolean().default(false),
});
export type AgentListQueryDto = z.infer<typeof agentListQuerySchema>;

export const platformLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});
export type PlatformLoginDto = z.infer<typeof platformLoginSchema>;

export const platformMfaSchema = z.object({
  challenge_token: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'MFA code must contain 6 digits'),
});
export type PlatformMfaDto = z.infer<typeof platformMfaSchema>;

export const platformTenantStatusSchema = z.object({
  status: z.enum(['active', 'suspended', 'closed']),
  reason: z.string().trim().min(3).max(1000),
});
export type PlatformTenantStatusDto = z.infer<typeof platformTenantStatusSchema>;

export const platformTenantPlanSchema = z.object({
  plan_tier: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_-]{1,49}$/, 'Use a valid plan key.'),
  reason: z.string().trim().min(3).max(1000),
});
export type PlatformTenantPlanDto = z.infer<typeof platformTenantPlanSchema>;

export const platformAdminRoleSchema = z.enum(['superadmin', 'admin', 'support']);
export type PlatformAdminRole = z.infer<typeof platformAdminRoleSchema>;

export const platformAdminIdSchema = z.string().uuid('Platform administrator ID must be a valid UUID');
export const platformAdminInvitationIdSchema = z.string().uuid('Platform invitation ID must be a valid UUID');

export const createPlatformAdminInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  full_name: z.string().trim().min(2).max(255),
  role: platformAdminRoleSchema,
  expires_in_hours: z.number().int().min(1).max(168).default(72),
});
export type CreatePlatformAdminInvitationDto = z.infer<typeof createPlatformAdminInvitationSchema>;

export const updatePlatformAdminSchema = z.object({
  role: platformAdminRoleSchema.optional(),
  is_active: z.boolean().optional(),
  reason: z.string().trim().min(3).max(1000),
}).refine((value) => value.role !== undefined || value.is_active !== undefined, 'A role or status change is required');
export type UpdatePlatformAdminDto = z.infer<typeof updatePlatformAdminSchema>;

export const platformAdminReasonSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const platformForgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

export const platformResetPasswordSchema = z.object({
  token: z.string().min(32),
  password: z.string().min(16).regex(/[A-Za-z]/).regex(/[0-9]/),
});

export const platformChangePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(16).regex(/[A-Za-z]/).regex(/[0-9]/),
});

export const platformSessionIdSchema = z.string().uuid('Platform session ID must be a valid UUID');

export const acceptPlatformAdminInvitationSchema = z.object({
  token: z.string().min(32),
  password: z.string().min(16).regex(/[A-Za-z]/).regex(/[0-9]/),
  code: z.string().regex(/^\d{6}$/),
});
export type AcceptPlatformAdminInvitationDto = z.infer<typeof acceptPlatformAdminInvitationSchema>;

export const completePlatformAdminMfaResetSchema = z.object({
  token: z.string().min(32),
  code: z.string().regex(/^\d{6}$/),
});
export type CompletePlatformAdminMfaResetDto = z.infer<typeof completePlatformAdminMfaResetSchema>;

export const platformAuditQuerySchema = paginationSchema.extend({
  tenant_id: z.preprocess((value) => value === '' ? undefined : value, z.string().uuid().optional()),
  actor_type: z.preprocess((value) => value === '' ? undefined : value, z.enum(['tenant_user', 'platform_admin', 'system']).optional()),
  action: z.string().trim().max(100).default(''),
});
export type PlatformAuditQueryDto = z.infer<typeof platformAuditQuerySchema>;

export const tokenVerificationSchema = z.object({ token: z.string().min(32) });
export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email() });
export const resetPasswordSchema = z.object({
  token: z.string().min(32),
  password: z.string().min(12).regex(/[A-Za-z]/).regex(/[0-9]/),
});
export const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(12).regex(/[A-Za-z]/).regex(/[0-9]/),
});
export const sessionIdSchema = z.string().uuid('Session ID must be a valid UUID');
export const mfaConfirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
export const mfaLoginSchema = z.object({ challenge_token: z.string().min(32), code: z.string().regex(/^\d{6}$/) });
export const mfaDisableSchema = z.object({ password: z.string().min(1), code: z.string().regex(/^\d{6}$/) });

/**
 * Auth Token Payload Interface
 */
export interface JwtPayload {
  userId: string;
  tenantId: string;
  email: string;
  role: string;
  planTier: string;
  userAuthVersion: number;
  tenantAuthVersion: number;
  emailVerified: boolean;
  tokenType: 'access' | 'refresh';
  jti: string;
  sessionJti: string;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
}

export interface ApiKeyContext {
  apiKeyId: string;
  tenantId: string;
  keyPrefix: string;
  keyName: string;
  permissions: string[];
  planTier: string;
  requestsPerMinute: number;
}

export interface PlatformJwtPayload {
  platformAdminId: string;
  email: string;
  role: PlatformAdminRole;
  authVersion: number;
  tokenType: 'platform_access' | 'platform_refresh' | 'mfa_challenge';
  jti: string;
  sessionJti?: string;
}

/**
 * Auth Response Interface
 */
export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  tenant: {
    id: string;
    name: string;
    domain: string;
    vertical: string;
    plan_tier: string;
    custom_branding: Record<string, unknown>;
    status: string;
  };
  user: {
    id: string;
    email: string;
    full_name: string;
    role: string;
  };
}
