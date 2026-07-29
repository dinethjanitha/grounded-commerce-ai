import { dashboardApi } from '@/lib/api/axios-client';
import type { PlatformLoginFormValues, PlatformMfaFormValues } from './schemas';
import type { PlatformProfile } from './types';

export interface PlatformTenantSummary {
  id: string;
  name: string;
  domain: string;
  vertical: 'ecommerce' | 'hospitality' | 'services';
  plan_tier: 'starter' | 'pro' | 'enterprise';
  status: 'active' | 'suspended' | 'closed';
  user_count: number | string;
  created_at: string;
  updated_at: string;
}

export interface PlatformTenantDetail extends PlatformTenantSummary {
  monthly_message_quota: number | string;
  settings: Record<string, unknown>;
  custom_branding: Record<string, unknown>;
  suspended_at: string | null;
  suspended_reason: string | null;
  active_api_key_count: number | string;
}

export interface PlatformTenantPage {
  tenants: PlatformTenantSummary[];
  page: number;
  limit: number;
  total: number;
}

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

export async function getPlatformTenants(page = 1, search = '') {
  return (await dashboardApi.get<PlatformTenantPage>('/platform/tenants', {
    params: { page, limit: 20, search },
  })).data;
}

export async function getPlatformTenant(tenantId: string) {
  return (await dashboardApi.get<{ tenant: PlatformTenantDetail }>(`/platform/tenants/${encodeURIComponent(tenantId)}`)).data.tenant;
}
