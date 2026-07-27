import { z } from 'zod';

export const loginFormSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid work email address.')),
  password: z.string().min(1, 'Enter your password.'),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const registerFormSchema = z.object({
  company_name: z.string().trim().min(2, 'Company name must contain at least 2 characters.'),
  domain: z.string().trim().toLowerCase().regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Enter a valid company domain.'),
  vertical: z.enum(['ecommerce', 'hospitality', 'services']),
  full_name: z.string().trim().min(2, 'Enter your full name.'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid work email address.')),
  password: z.string().min(12, 'Use at least 12 characters.').regex(/[A-Za-z]/, 'Include at least one letter.').regex(/[0-9]/, 'Include at least one number.'),
  confirm_password: z.string(),
}).refine((values) => values.password === values.confirm_password, {
  path: ['confirm_password'], message: 'Passwords do not match.',
});

export type RegisterFormValues = z.infer<typeof registerFormSchema>;

export const mfaLoginFormSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});

export type MfaLoginFormValues = z.infer<typeof mfaLoginFormSchema>;

export const emailRequestFormSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
});

export type EmailRequestFormValues = z.infer<typeof emailRequestFormSchema>;

export const resetPasswordFormSchema = z.object({
  password: z.string().min(12, 'Use at least 12 characters.').regex(/[A-Za-z]/, 'Include at least one letter.').regex(/[0-9]/, 'Include at least one number.'),
  confirm_password: z.string(),
}).refine((values) => values.password === values.confirm_password, {
  path: ['confirm_password'], message: 'Passwords do not match.',
});

export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

export const changePasswordFormSchema = z.object({
  current_password: z.string().min(1, 'Enter your current password.'),
  new_password: z.string().min(12, 'Use at least 12 characters.').regex(/[A-Za-z]/, 'Include at least one letter.').regex(/[0-9]/, 'Include at least one number.'),
  confirm_password: z.string(),
}).refine((values) => values.new_password === values.confirm_password, {
  path: ['confirm_password'], message: 'Passwords do not match.',
});

export type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>;

export const disableMfaFormSchema = z.object({
  password: z.string().min(1, 'Enter your password.'),
  code: z.string().regex(/^\d{6}$/, 'Enter a valid 6-digit code.'),
});

export type DisableMfaFormValues = z.infer<typeof disableMfaFormSchema>;
