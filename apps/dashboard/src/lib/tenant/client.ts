import { dashboardApi } from '@/lib/api/axios-client';
import type { ApiKeyFormValues, CompanySettingsFormValues, InvitationAcceptanceValues, InvitationFormValues } from './schemas';

export type TenantRole = 'owner' | 'admin' | 'agent' | 'viewer';
export type ApiKeyPermission = 'chat:read' | 'chat:write' | 'config:read';

export interface TenantApiKey {
  id: string;
  key_prefix: string;
  name: string;
  permissions: ApiKeyPermission[];
  is_active: boolean;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface CreatedTenantApiKey extends Omit<TenantApiKey, 'is_active' | 'last_used_at' | 'revoked_at'> {
  api_key: string;
}

export interface TenantMember {
  id: string;
  email: string;
  full_name: string;
  role: TenantRole;
  is_active: boolean;
  deactivated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TenantInvitation {
  id: string;
  email: string;
  role: Exclude<TenantRole, 'owner'>;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invited_by: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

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

export async function getTenantMembers(page = 1, search = '') {
  return (await dashboardApi.get<{ members: TenantMember[]; page: number; limit: number; total: number }>('/tenant/members', {
    params: { page, limit: 20, search },
  })).data;
}

export async function updateTenantMember(memberId: string, values: { role?: TenantRole; is_active?: boolean }) {
  return (await dashboardApi.patch<{ member: TenantMember }>(`/tenant/members/${encodeURIComponent(memberId)}`, values)).data.member;
}

export async function deactivateTenantMember(memberId: string) {
  await dashboardApi.delete(`/tenant/members/${encodeURIComponent(memberId)}`);
}

export async function transferTenantOwnership(memberId: string) {
  await dashboardApi.post(`/tenant/members/${encodeURIComponent(memberId)}/transfer-ownership`);
}

export async function getTenantInvitations() {
  return (await dashboardApi.get<{ invitations: TenantInvitation[] }>('/tenant/invitations')).data.invitations;
}

export async function createTenantInvitation(values: InvitationFormValues) {
  return (await dashboardApi.post<{ invitation: TenantInvitation }>('/tenant/invitations', values)).data.invitation;
}

export async function resendTenantInvitation(invitationId: string) {
  return (await dashboardApi.post<{ invitation: TenantInvitation }>(`/tenant/invitations/${encodeURIComponent(invitationId)}/resend`)).data.invitation;
}

export async function revokeTenantInvitation(invitationId: string) {
  await dashboardApi.delete(`/tenant/invitations/${encodeURIComponent(invitationId)}`);
}

export async function acceptTenantInvitation(token: string, values: InvitationAcceptanceValues) {
  return (await dashboardApi.post<{ user: TenantMember }>('/auth/accept-invitation', {
    token, full_name: values.full_name, password: values.password,
  })).data.user;
}

export async function getTenantApiKeys() {
  return (await dashboardApi.get<{ api_keys: TenantApiKey[] }>('/tenant/api-keys')).data.api_keys;
}

export async function createTenantApiKey(values: ApiKeyFormValues) {
  return (await dashboardApi.post<CreatedTenantApiKey>('/tenant/api-keys', values)).data;
}

export async function revokeTenantApiKey(apiKeyId: string) {
  await dashboardApi.delete(`/tenant/api-keys/${encodeURIComponent(apiKeyId)}`);
}
