import axios from 'axios';
import { dashboardApi } from '@/lib/api/axios-client';
import type { AuthProfile } from './types';
import type { EmailRequestFormValues, LoginFormValues, MfaLoginFormValues, RegisterFormValues, ResetPasswordFormValues } from './schemas';

export type LoginResult = AuthProfile | { mfa_required: true };

export interface RegistrationResult extends AuthProfile {
  email_verification: { already_verified?: boolean; sent?: boolean; verification_token?: string };
}

export async function login(values: LoginFormValues) {
  return (await dashboardApi.post<LoginResult>('/auth/login', values)).data;
}

export async function register(values: RegisterFormValues) {
  const payload = {
    company_name: values.company_name,
    domain: values.domain,
    vertical: values.vertical,
    full_name: values.full_name,
    email: values.email,
    password: values.password,
  };
  return (await dashboardApi.post<RegistrationResult>('/auth/register', payload)).data;
}

export async function verifyLoginMfa(values: MfaLoginFormValues) {
  return (await dashboardApi.post<AuthProfile>('/auth/mfa/verify', values)).data;
}

export async function loginWithGoogle(idToken: string) {
  return (await dashboardApi.post<AuthProfile>('/auth/google', { id_token: idToken })).data;
}

export async function logout() {
  await dashboardApi.post('/auth/logout');
}

export async function verifyEmail(token: string) {
  await dashboardApi.post('/auth/verify-email', { token });
}

export async function requestPasswordReset(values: EmailRequestFormValues) {
  return (await dashboardApi.post<{ accepted: true; reset_token?: string }>('/auth/forgot-password', values)).data;
}

export async function resendEmailVerification(values: EmailRequestFormValues) {
  return (await dashboardApi.post<{ accepted: true; verification_token?: string }>('/auth/resend-verification', values)).data;
}

export async function resetPassword(token: string, values: ResetPasswordFormValues) {
  await dashboardApi.post('/auth/reset-password', { token, password: values.password });
}

export function getApiErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<{ error?: string }>(error)) return error.response?.data?.error || fallback;
  return fallback;
}
