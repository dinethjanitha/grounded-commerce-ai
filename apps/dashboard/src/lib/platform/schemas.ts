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

const lifecycleReason = z.string().trim().min(3, 'Provide an administrative reason with at least 3 characters.').max(1000, 'Keep the reason under 1,000 characters.');

export const platformPlanChangeSchema = z.object({
  plan_tier: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_-]{1,49}$/, 'Use a valid plan key.'),
  reason: lifecycleReason,
});
export type PlatformPlanChangeValues = z.infer<typeof platformPlanChangeSchema>;

export const platformStatusChangeSchema = z.object({
  reason: lifecycleReason,
});
export type PlatformStatusChangeValues = z.infer<typeof platformStatusChangeSchema>;

export const platformAdministratorInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
  full_name: z.string().trim().min(2, 'Enter the administrator name.').max(255),
  role: z.enum(['superadmin', 'admin', 'support']),
});
export type PlatformAdministratorInvitationValues = z.infer<typeof platformAdministratorInvitationSchema>;

export const platformAdministratorChangeSchema = z.object({
  reason: lifecycleReason,
});
export type PlatformAdministratorChangeValues = z.infer<typeof platformAdministratorChangeSchema>;

export const platformActivationSchema = z.object({
  password: z.string().min(16, 'Use at least 16 characters.').regex(/[A-Za-z]/, 'Include a letter.').regex(/[0-9]/, 'Include a number.'),
  confirm_password: z.string(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
}).refine((value) => value.password === value.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match.' });
export type PlatformActivationValues = z.infer<typeof platformActivationSchema>;

export const platformMfaRecoverySchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});
export type PlatformMfaRecoveryValues = z.infer<typeof platformMfaRecoverySchema>;

export const platformPasswordRecoveryRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid administrator email address.')),
});
export type PlatformPasswordRecoveryRequestValues = z.infer<typeof platformPasswordRecoveryRequestSchema>;

export const platformResetPasswordSchema = z.object({
  password: z.string().min(16, 'Use at least 16 characters.').regex(/[A-Za-z]/, 'Include a letter.').regex(/[0-9]/, 'Include a number.'),
  confirm_password: z.string(),
}).refine((value) => value.password === value.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match.' });
export type PlatformResetPasswordValues = z.infer<typeof platformResetPasswordSchema>;

export const platformChangePasswordSchema = z.object({
  current_password: z.string().min(1, 'Enter your current password.'),
  new_password: z.string().min(16, 'Use at least 16 characters.').regex(/[A-Za-z]/, 'Include a letter.').regex(/[0-9]/, 'Include a number.'),
  confirm_password: z.string(),
}).refine((value) => value.new_password === value.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match.' });
export type PlatformChangePasswordValues = z.infer<typeof platformChangePasswordSchema>;
