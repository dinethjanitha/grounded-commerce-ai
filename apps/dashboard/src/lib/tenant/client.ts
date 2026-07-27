import { dashboardApi } from '@/lib/api/axios-client';
import type { CompanySettingsFormValues } from './schemas';

export interface TenantProfile {
  id: string;
  name: string;
  domain: string;
  vertical: 'ecommerce' | 'hospitality' | 'services';
  plan_tier: string;
  monthly_message_quota: number | string;
  custom_branding: Record<string, unknown>;
  settings: Record<string, unknown>;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface TenantEntitlements {
  plan_tier: string;
  max_users: number | string;
  max_api_keys: number | string;
  max_documents: number | string;
  storage_bytes: number | string;
  requests_per_minute: number | string;
  monthly_messages: number | string;
  features: string[] | Record<string, unknown>;
  current_users: number | string;
  current_api_keys: number | string;
  current_documents: number | string;
  current_storage_bytes: number | string;
}

export async function getTenantProfile() {
  return (await dashboardApi.get<{ tenant: TenantProfile }>('/tenant')).data.tenant;
}

export async function updateTenantProfile(current: TenantProfile, values: CompanySettingsFormValues) {
  return (await dashboardApi.patch<{ tenant: TenantProfile }>('/tenant', {
    name: values.name,
    domain: values.domain,
    vertical: values.vertical,
    settings: { ...current.settings, timezone: values.timezone, locale: values.locale },
  })).data.tenant;
}

export async function getTenantEntitlements() {
  return (await dashboardApi.get<{ entitlements: TenantEntitlements }>('/tenant/entitlements')).data.entitlements;
}
