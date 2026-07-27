import { dashboardApi } from '@/lib/api/axios-client';
import type { ChangePasswordFormValues, DisableMfaFormValues } from '@/lib/auth/schemas';

export interface SecurityProfile {
  email_verified: boolean;
  email_verified_at: string | null;
  mfa_enabled: boolean;
  password_changed_at: string | null;
  failed_login_attempts: number;
  locked_until: string | null;
}

export interface AccountSession {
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

export interface SecurityEvent {
  id: string;
  event_type: string;
  success: boolean;
  ip_address: string | null;
  user_agent: string | null;
  request_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface MfaSetup { secret: string; otpauth_url: string }

export async function getSecurityProfile() { return (await dashboardApi.get<SecurityProfile>('/account/security-profile')).data; }
export async function getSessions() { return (await dashboardApi.get<{ sessions: AccountSession[] }>('/account/sessions')).data.sessions; }
export async function revokeSession(sessionId: string) {
  return (await dashboardApi.delete<{ current_session_revoked: boolean }>(`/account/sessions/${encodeURIComponent(sessionId)}`)).data;
}
export async function getSecurityEvents() { return (await dashboardApi.get<{ events: SecurityEvent[] }>('/account/security-events')).data.events; }
export async function changePassword(values: ChangePasswordFormValues) { await dashboardApi.post('/account/change-password', { current_password: values.current_password, new_password: values.new_password }); }
export async function setupMfa() { return (await dashboardApi.post<MfaSetup>('/account/mfa/setup')).data; }
export async function confirmMfa(code: string) { await dashboardApi.post('/account/mfa/confirm', { code }); }
export async function disableMfa(values: DisableMfaFormValues) { await dashboardApi.delete('/account/mfa/disable', { data: values }); }
export async function logoutAllSessions() { await dashboardApi.post('/account/logout-all'); }
