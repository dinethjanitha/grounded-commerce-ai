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
