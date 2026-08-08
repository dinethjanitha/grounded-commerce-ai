import { z } from 'zod';

export const companySettingsSchema = z.object({
  name: z.string().trim().min(2, 'Company name must contain at least 2 characters.').max(255),
  domain: z.string().trim().toLowerCase().regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'Enter a valid company domain.',
  ),
  vertical: z.enum(['ecommerce', 'hospitality', 'services']),
  timezone: z.string().trim().min(1, 'Select a timezone.'),
  locale: z.enum(['en-US', 'en-GB', 'si-LK']),
});

export type CompanySettingsFormValues = z.infer<typeof companySettingsSchema>;

export const invitationFormSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
  role: z.enum(['admin', 'agent', 'viewer']),
  expires_in_hours: z.coerce.number().int().min(1).max(168),
});

export type InvitationFormValues = z.infer<typeof invitationFormSchema>;
export type InvitationFormInput = z.input<typeof invitationFormSchema>;

export const invitationAcceptanceSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter your full name.').max(255),
  password: z.string().min(12, 'Use at least 12 characters.').regex(/[A-Za-z]/, 'Include at least one letter.').regex(/[0-9]/, 'Include at least one number.'),
  confirm_password: z.string(),
}).refine((values) => values.password === values.confirm_password, {
  path: ['confirm_password'], message: 'Passwords do not match.',
});

export type InvitationAcceptanceValues = z.infer<typeof invitationAcceptanceSchema>;

export const knowledgeCreateSchema = z.object({
  kind: z.enum(['product', 'faq', 'policy', 'article']),
  title: z.string().trim().min(2, 'Enter a title.').max(255),
  content: z.string().trim().min(1, 'Enter the knowledge content.').max(500_000),
  language: z.string().trim().regex(/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/, 'Use a valid language code.'),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  structured_data: z.record(z.string(), z.unknown()),
});
export type KnowledgeCreateValues = z.infer<typeof knowledgeCreateSchema>;
export const knowledgeUpdateSchema = knowledgeCreateSchema.partial().refine((value) => Object.keys(value).length > 0, 'Enter at least one field to update.');
export type KnowledgeUpdateValues = z.infer<typeof knowledgeUpdateSchema>;

export const apiKeyFormSchema = z.object({
  name: z.string().trim().min(2, 'Key name must contain at least 2 characters.').max(100),
  permissions: z.array(z.enum(['chat:read', 'chat:write', 'config:read'])).min(1, 'Select at least one permission.'),
  expires_in_days: z.number().int().min(1).max(365),
});

export type ApiKeyFormValues = z.infer<typeof apiKeyFormSchema>;

export const queueFormSchema = z.object({
  name:z.string().trim().min(2,'Queue name must contain at least 2 characters.').max(120),
  description:z.string().trim().max(500).optional(), supported_channels:z.array(z.enum(['web','whatsapp','playground'])).min(1,'Select at least one channel.'),
  supported_languages:z.string().trim().min(2,'Enter at least one language code.'), required_skills:z.string().max(500), preferred_skills:z.string().max(500),
  default_priority:z.enum(['low','normal','high','urgent']), strategy:z.enum(['manual','least_loaded','round_robin']),
  acceptance_timeout_seconds:z.coerce.number().int().min(10).max(3600), sla_target_seconds:z.union([z.coerce.number().int().min(60).max(604800),z.literal('')]),
});
export type QueueFormValues=z.infer<typeof queueFormSchema>; export type QueueFormInput=z.input<typeof queueFormSchema>;
export const tagFormSchema=z.object({name:z.string().trim().min(1,'Enter a tag name.').max(60),color:z.string().regex(/^#[0-9A-Fa-f]{6}$/,'Select a valid color.')});
export type TagFormValues=z.infer<typeof tagFormSchema>;
