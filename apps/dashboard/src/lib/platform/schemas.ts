import { z } from 'zod';

export const platformLoginFormSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid administrator email address.')),
  password: z.string().min(1, 'Enter your password.'),
});

export type PlatformLoginFormValues = z.infer<typeof platformLoginFormSchema>;

export const platformMfaFormSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});

export type PlatformMfaFormValues = z.infer<typeof platformMfaFormSchema>;
