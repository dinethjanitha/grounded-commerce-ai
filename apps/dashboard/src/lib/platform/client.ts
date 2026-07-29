import { dashboardApi } from '@/lib/api/axios-client';
import type { PlatformLoginFormValues, PlatformMfaFormValues } from './schemas';
import type { PlatformProfile } from './types';

export async function platformLogin(values: PlatformLoginFormValues) {
  return (await dashboardApi.post<{ mfa_required: true }>('/platform/auth/login', values)).data;
}

export async function verifyPlatformMfa(values: PlatformMfaFormValues) {
  return (await dashboardApi.post<PlatformProfile>('/platform/auth/verify-mfa', values)).data;
}

export async function getPlatformSession() {
  return (await dashboardApi.get<PlatformProfile>('/platform/auth/session')).data;
}

export async function platformLogout() {
  await dashboardApi.post('/platform/auth/logout');
}
