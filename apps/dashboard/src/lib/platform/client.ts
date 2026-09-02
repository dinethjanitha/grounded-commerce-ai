import { dashboardApi } from '@/lib/api/axios-client';
import type {
  PlatformActivationValues, PlatformAdministratorChangeValues, PlatformAdministratorInvitationValues,
  PlatformLoginFormValues, PlatformMfaFormValues, PlatformMfaRecoveryValues,
  PlatformChangePasswordValues, PlatformPasswordRecoveryRequestValues, PlatformPlanChangeValues,
  PlatformResetPasswordValues, PlatformStatusChangeValues,
} from './schemas';
import type { PlatformProfile } from './types';

export interface PlatformTenantSummary {
  id: string;
  name: string;
  domain: string;
  vertical: 'ecommerce' | 'hospitality' | 'services';
  plan_tier: string;
  status: 'active' | 'suspended' | 'closed';
  user_count: number | string;
  created_at: string;
  updated_at: string;
}
export interface PlatformUsageSummary { from: string; to: string; breakdown: Array<{ tenant_id: string; tenant_name: string; usage_day: string; operation_type: string; provider: string; model: string | null; status: string; request_count: number | string; failure_count: number | string; fallback_count: number | string; prompt_tokens: number | string; completion_tokens: number | string; total_tokens: number | string; provider_cost_usd: string; average_latency_ms: string }> }
export async function getPlatformUsageSummary(from?: string, to?: string, tenant_id?: string) { return (await dashboardApi.get<PlatformUsageSummary>('/platform/usage/summary', { params: { from, to, tenant_id } })).data; }
export interface PlatformOverview { contract_version: 'platform-overview-v1'; generated_at: string; window: '24h'; tenants: { total: number; active: number; suspended: number; closed: number }; activity: { requests: number; completed: number; failed: number; average_latency_ms: number }; services: Array<{ name: string; status: 'ok' | 'degraded' | 'unknown'; detail: string }> }
export async function getPlatformOverview() { return (await dashboardApi.get<PlatformOverview>('/platform/overview')).data; }
export interface PlatformFailure { operation_id: string; tenant_id: string; status: string; error_code: string | null; provider: string | null; model: string | null; latency_ms: number | null; created_at: string }
export async function getPlatformFailures() { return (await dashboardApi.get<{ failures: PlatformFailure[] }>('/platform/failures')).data.failures; }
export interface PlatformPlan { plan_tier: string; display_name: string; description: string; status: 'active'|'private'|'archived'; trial_days: number; features: Record<string, boolean>; display_order: number; max_users: number; max_api_keys: number; max_documents: number; storage_bytes: number; requests_per_minute: number; monthly_messages: number; currency: string | null; monthly_price: string | null; annual_price: string | null; effective_from: string | null }
export async function getPlatformPlans() { return (await dashboardApi.get<{ plans: PlatformPlan[] }>('/platform/plans')).data.plans; }
export async function createPlatformPlan(values: Record<string, unknown>) { return (await dashboardApi.post<{ plan: PlatformPlan }>('/platform/plans', values)).data.plan; }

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

export interface PlatformAuditLog {
  id: string;
  tenant_id: string | null;
  tenant_name: string | null;
  tenant_domain: string | null;
  actor_type: 'tenant_user' | 'platform_admin' | 'system';
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  ip_address: string | null;
  request_id: string | null;
  reason: string | null;
  created_at: string;
}

export type PlatformAdministratorRole = 'superadmin' | 'admin' | 'support';

export interface PlatformAdministrator {
  id: string;
  email: string;
  full_name: string;
  role: PlatformAdministratorRole;
  is_active: boolean;
  mfa_reset_required: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlatformAdministratorInvitation {
  id: string;
  email: string;
  full_name: string;
  role: PlatformAdministratorRole;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invited_by: string;
  expires_at: string;
  created_at: string;
  delivery_status?: 'pending' | 'sent' | 'failed';
  activation_token?: string;
}

export interface PlatformAdministratorPage {
  administrators: PlatformAdministrator[];
  invitations: PlatformAdministratorInvitation[];
  page: number;
  limit: number;
  total: number;
}

export interface PlatformEnrollmentContext {
  email: string;
  full_name: string;
  role?: PlatformAdministratorRole;
  mfa_secret: string;
  otpauth_url: string;
  expires_at: string;
}

export interface PlatformSecurityProfile {
  password_changed_at: string | null;
  failed_login_attempts: number;
  locked_until: string | null;
  mfa_required: true;
  mfa_reset_required: boolean;
}

export interface PlatformSession {
  id: string;
  is_current: boolean;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  revoked_at: string | null;
  ip_address: string | null;
  user_agent: string | null;
  device_name: string | null;
}

export interface PlatformSecurityEvent {
  id: string;
  event_type: string;
  success: boolean;
  ip_address: string | null;
  user_agent: string | null;
  request_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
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

export async function changePlatformTenantPlan(tenantId: string, values: PlatformPlanChangeValues) {
  return (await dashboardApi.post<{ tenant: { id: string; plan_tier: PlatformTenantDetail['plan_tier']; auth_version: number } }>(`/platform/tenants/${encodeURIComponent(tenantId)}/plan`, values)).data.tenant;
}
export interface PlatformTenantTrial { id: string; tenant_id: string; plan_tier: string; status: 'trialing'|'active'|'expired'|'canceled'; trial_started_at: string | null; trial_ends_at: string | null; trial_reason: string | null }
export async function getPlatformTenantTrial(tenantId: string) { return (await dashboardApi.get<{ subscription: PlatformTenantTrial | null }>(`/platform/tenants/${tenantId}/trial`)).data.subscription; }
export async function grantPlatformTenantTrial(tenantId: string, values: { plan_tier: string; days: number; reason: string }) { return (await dashboardApi.post<{ subscription: PlatformTenantTrial }>(`/platform/tenants/${tenantId}/trial`, values)).data.subscription; }
export async function extendPlatformTenantTrial(tenantId: string, values: { days?: number; reason: string }) { return (await dashboardApi.post<{ subscription: PlatformTenantTrial }>(`/platform/tenants/${tenantId}/trial/extend`, values)).data.subscription; }
export async function endPlatformTenantTrial(tenantId: string, reason: string) { return (await dashboardApi.post<{ subscription: PlatformTenantTrial }>(`/platform/tenants/${tenantId}/trial/end`, { reason })).data.subscription; }
export async function convertPlatformTenantTrial(tenantId: string, reason: string) { return (await dashboardApi.post<{ subscription: PlatformTenantTrial }>(`/platform/tenants/${tenantId}/trial/convert`, { reason })).data.subscription; }

export async function changePlatformTenantStatus(tenantId: string, status: PlatformTenantDetail['status'], values: PlatformStatusChangeValues) {
  return (await dashboardApi.post<{ tenant: { id: string; status: PlatformTenantDetail['status']; auth_version: number } }>(`/platform/tenants/${encodeURIComponent(tenantId)}/status`, { status, reason: values.reason })).data.tenant;
}

export async function getPlatformTenantAuditLogs(tenantId: string, page = 1) {
  return (await dashboardApi.get<{ audit_logs: PlatformAuditLog[]; page: number; limit: number; total: number }>('/platform/audit-logs', {
    params: { tenant_id: tenantId, page, limit: 10 },
  })).data;
}

export interface PlatformAuditFilters {
  page?: number;
  tenant_id?: string;
  actor_type?: PlatformAuditLog['actor_type'] | '';
  action?: string;
  search?: string;
}

export async function getPlatformAuditLogs(filters: PlatformAuditFilters = {}) {
  return (await dashboardApi.get<{ audit_logs: PlatformAuditLog[]; page: number; limit: number; total: number }>('/platform/audit-logs', {
    params: { page: filters.page || 1, limit: 20, tenant_id: filters.tenant_id || undefined, actor_type: filters.actor_type || undefined, action: filters.action || '', search: filters.search || '' },
  })).data;
}

export async function getPlatformAdministrators(page = 1, search = '') {
  return (await dashboardApi.get<PlatformAdministratorPage>('/platform/administrators', { params: { page, limit: 20, search } })).data;
}

export async function invitePlatformAdministrator(values: PlatformAdministratorInvitationValues) {
  return (await dashboardApi.post<{ invitation: PlatformAdministratorInvitation }>('/platform/administrators/invitations', { ...values, expires_in_hours: 72 })).data.invitation;
}

export async function resendPlatformAdministratorInvitation(invitationId: string) {
  return (await dashboardApi.post<{ invitation: PlatformAdministratorInvitation }>(`/platform/administrators/invitations/${encodeURIComponent(invitationId)}/resend`)).data.invitation;
}

export async function revokePlatformAdministratorInvitation(invitationId: string, values: PlatformAdministratorChangeValues) {
  return (await dashboardApi.post<{ invitation: PlatformAdministratorInvitation }>(`/platform/administrators/invitations/${encodeURIComponent(invitationId)}/revoke`, values)).data.invitation;
}

export async function updatePlatformAdministrator(adminId: string, change: { role?: PlatformAdministratorRole; is_active?: boolean }, values: PlatformAdministratorChangeValues) {
  return (await dashboardApi.patch<{ admin: PlatformAdministrator }>(`/platform/administrators/${encodeURIComponent(adminId)}`, { ...change, reason: values.reason })).data.admin;
}

export async function resetPlatformAdministratorMfa(adminId: string, values: PlatformAdministratorChangeValues) {
  return (await dashboardApi.post<{ delivery_status: string; recovery_token?: string }>(`/platform/administrators/${encodeURIComponent(adminId)}/mfa-reset`, values)).data;
}

export async function getPlatformInvitation(token: string) {
  return (await dashboardApi.get<{ invitation: PlatformEnrollmentContext }>('/platform/auth/invitations', { params: { token } })).data.invitation;
}

export async function acceptPlatformInvitation(token: string, values: PlatformActivationValues) {
  return (await dashboardApi.post<{ admin: PlatformAdministrator }>('/platform/auth/invitations', { token, password: values.password, code: values.code })).data.admin;
}

export async function getPlatformMfaRecovery(token: string) {
  return (await dashboardApi.get<{ recovery: PlatformEnrollmentContext }>('/platform/auth/mfa-reset', { params: { token } })).data.recovery;
}

export async function completePlatformMfaRecovery(token: string, values: PlatformMfaRecoveryValues) {
  return (await dashboardApi.post<{ admin: PlatformAdministrator }>('/platform/auth/mfa-reset', { token, code: values.code })).data.admin;
}

export async function requestPlatformPasswordReset(values: PlatformPasswordRecoveryRequestValues) {
  return (await dashboardApi.post<{ accepted: true; reset_token?: string }>('/platform/auth/forgot-password', values)).data;
}

export async function resetPlatformPassword(token: string, values: PlatformResetPasswordValues) {
  await dashboardApi.post('/platform/auth/reset-password', { token, password: values.password });
}

export async function getPlatformSecurityProfile() {
  return (await dashboardApi.get<PlatformSecurityProfile>('/platform/security/profile')).data;
}

export async function changePlatformPassword(values: PlatformChangePasswordValues) {
  await dashboardApi.post('/platform/security/change-password', { current_password: values.current_password, new_password: values.new_password });
}

export async function getPlatformSessions() {
  return (await dashboardApi.get<{ sessions: PlatformSession[] }>('/platform/security/sessions')).data.sessions;
}

export async function revokePlatformSession(sessionId: string) {
  return (await dashboardApi.delete<{ current_session_revoked: boolean }>(`/platform/security/sessions/${encodeURIComponent(sessionId)}`)).data;
}

export async function logoutAllPlatformSessions() {
  await dashboardApi.post('/platform/security/logout-all');
}

export async function getPlatformSecurityEvents() {
  return (await dashboardApi.get<{ events: PlatformSecurityEvent[] }>('/platform/security/events')).data.events;
}
