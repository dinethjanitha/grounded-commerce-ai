import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import postgres from 'postgres';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDirectory, '../../../.env') });

const baseUrl = process.env.DASHBOARD_TEST_URL || 'http://127.0.0.1:3000';
const apiBaseUrl = process.env.API_TEST_URL || 'http://127.0.0.1:4000';
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const domain = `bff-${suffix}.example.test`;
const email = `bff-${suffix}@example.test`;
const invitedEmail = `bff-member-${suffix}@example.test`;
const revokedInviteEmail = `bff-revoked-${suffix}@example.test`;
const password = 'Bff-Acceptance-Password-123';
const cookies = new Map();

function captureCookies(headers) {
  const values = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie')].filter(Boolean);
  for (const value of values) {
    const [pair] = value.split(';');
    const separator = pair.indexOf('=');
    const name = pair.slice(0, separator);
    const cookieValue = pair.slice(separator + 1);
    if (cookieValue) cookies.set(name, cookieValue); else cookies.delete(name);
  }
  return values;
}

async function request(method, pathname, body, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    redirect: options.redirect || 'follow',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookies.size ? { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookies = captureCookies(response.headers);
  const contentType = response.headers.get('content-type') || '';
  const responseBody = contentType.includes('application/json') ? await response.json() : await response.text();
  return { response, body: responseBody, setCookies };
}

async function main() {
  if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL is required for acceptance-test cleanup.');
  const sql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  try {
    const registration = await request('POST', '/api/bff/auth/register', {
      company_name: 'BFF Acceptance Company', domain, vertical: 'services', full_name: 'BFF Test Owner', email, password,
    });
    assert.equal(registration.response.status, 201, `Registration failed: ${JSON.stringify(registration.body)}`);
    assert.ok(registration.body.email_verification.verification_token, 'Development registration did not return a verification token.');

    const verification = await request('POST', '/api/bff/auth/verify-email', { token: registration.body.email_verification.verification_token });
    assert.equal(verification.response.status, 204, 'Email verification through the BFF failed.');

    const login = await request('POST', '/api/bff/auth/login', { email, password });
    assert.equal(login.response.status, 200, `Login failed: ${JSON.stringify(login.body)}`);
    assert.equal('access_token' in login.body, false, 'The BFF exposed an access token in JSON.');
    assert.equal('refresh_token' in login.body, false, 'The BFF exposed a refresh token in JSON.');
    for (const name of ['ai_saas_access', 'ai_saas_refresh', 'ai_saas_profile']) assert.ok(cookies.has(name), `${name} cookie was not set.`);
    assert.ok(login.setCookies.filter((value) => /ai_saas_(access|refresh)=/.test(value)).every((value) => /HttpOnly/i.test(value)), 'Token cookies were not HttpOnly.');

    const session = await request('GET', '/api/bff/auth/session');
    assert.equal(session.response.status, 200, 'Session resolution failed.');
    assert.equal(session.body.user.email, email, 'Session profile returned the wrong user.');

    const securityProfile = await request('GET', '/api/bff/account/security-profile');
    assert.equal(securityProfile.response.status, 200, 'Protected security profile failed through the BFF.');
    assert.equal(securityProfile.body.email_verified, true, 'Verified email state was not returned.');
    assert.equal(securityProfile.body.mfa_enabled, false, 'Initial MFA state was incorrect.');

    const tenantProfile = await request('GET', '/api/bff/tenant');
    assert.equal(tenantProfile.response.status, 200, 'Tenant profile failed through the BFF.');
    assert.equal(tenantProfile.body.tenant.domain, domain, 'Tenant profile returned the wrong company.');

    const entitlements = await request('GET', '/api/bff/tenant/entitlements');
    assert.equal(entitlements.response.status, 200, 'Tenant entitlements failed through the BFF.');
    assert.equal(entitlements.body.entitlements.plan_tier, 'starter', 'Tenant entitlements returned the wrong plan.');

    const tenantUpdate = await request('PATCH', '/api/bff/tenant', {
      name: 'BFF Acceptance Company Updated',
      settings: { timezone: 'Asia/Colombo', locale: 'en-GB' },
    });
    assert.equal(tenantUpdate.response.status, 200, `Tenant update failed: ${JSON.stringify(tenantUpdate.body)}`);
    assert.equal(tenantUpdate.body.tenant.name, 'BFF Acceptance Company Updated', 'Tenant name was not updated.');
    assert.equal(tenantUpdate.body.tenant.settings.timezone, 'Asia/Colombo', 'Tenant settings were not updated.');

    const updatedSession = await request('GET', '/api/bff/auth/session');
    assert.equal(updatedSession.body.tenant.name, 'BFF Acceptance Company Updated', 'The signed profile cookie retained stale tenant data.');

    const apiKey = await request('POST', '/api/bff/tenant/api-keys', {
      name: 'BFF acceptance integration', permissions: ['config:read'], expires_in_days: 30,
    });
    assert.equal(apiKey.response.status, 201, `API-key creation failed through the BFF: ${JSON.stringify(apiKey.body)}`);
    assert.match(apiKey.body.api_key, /^tpk_live_/, 'API-key creation did not return the one-time raw secret.');
    const rawApiKey = apiKey.body.api_key;

    const apiKeyList = await request('GET', '/api/bff/tenant/api-keys');
    assert.equal(apiKeyList.response.status, 200, 'API-key listing failed through the BFF.');
    assert.ok(apiKeyList.body.api_keys.some((item) => item.id === apiKey.body.id), 'Created API key was missing from the inventory.');
    assert.equal(apiKeyList.body.api_keys.some((item) => 'api_key' in item), false, 'API-key listing exposed a raw secret.');

    const apiKeyContext = await fetch(`${apiBaseUrl}/api/v1/auth/api-key-context`, {
      headers: { Accept: 'application/json', 'X-Tenant-Key': rawApiKey },
    });
    assert.equal(apiKeyContext.status, 200, 'The API key could not authenticate directly against the API.');
    const apiKeyContextBody = await apiKeyContext.json();
    assert.equal(apiKeyContextBody.api_key.id, apiKey.body.id, 'API-key authentication resolved the wrong key context.');

    const revokeApiKey = await request('DELETE', `/api/bff/tenant/api-keys/${apiKey.body.id}`);
    assert.equal(revokeApiKey.response.status, 204, 'API-key revocation failed through the BFF.');
    const revokedApiKeyContext = await fetch(`${apiBaseUrl}/api/v1/auth/api-key-context`, {
      headers: { Accept: 'application/json', 'X-Tenant-Key': rawApiKey },
    });
    assert.equal(revokedApiKeyContext.status, 401, 'A revoked API key was still accepted by the API.');

    const invitation = await request('POST', '/api/bff/tenant/invitations', { email: invitedEmail, role: 'viewer', expires_in_hours: 24 });
    assert.equal(invitation.response.status, 201, `Invitation creation failed: ${JSON.stringify(invitation.body)}`);
    assert.equal('invitation_token' in invitation.body.invitation, false, 'The BFF exposed a raw invitation token.');
    const invitationRows = await sql`SELECT payload FROM email_outbox WHERE recipient = ${invitedEmail} ORDER BY created_at DESC LIMIT 1`;
    const invitationLink = invitationRows[0]?.payload?.link;
    assert.ok(invitationLink, 'Invitation email was not queued with an acceptance link.');
    const invitationToken = new URL(invitationLink).searchParams.get('token');
    assert.ok(invitationToken, 'Invitation acceptance link did not contain a token.');

    const invitationList = await request('GET', '/api/bff/tenant/invitations');
    assert.equal(invitationList.response.status, 200, 'Invitation listing failed through the BFF.');
    assert.equal(invitationList.body.invitations.some((item) => 'invitation_token' in item), false, 'Invitation listing exposed a raw token.');

    const acceptance = await request('POST', '/api/bff/auth/accept-invitation', { token: invitationToken, full_name: 'BFF Invited Member', password });
    assert.equal(acceptance.response.status, 201, `Invitation acceptance failed: ${JSON.stringify(acceptance.body)}`);
    const invitationReuse = await request('POST', '/api/bff/auth/accept-invitation', { token: invitationToken, full_name: 'BFF Reuse', password });
    assert.equal(invitationReuse.response.status, 400, 'An invitation token was reusable through the BFF.');

    const memberList = await request('GET', `/api/bff/tenant/members?search=${encodeURIComponent(invitedEmail)}&page=1&limit=20`);
    assert.equal(memberList.response.status, 200, 'Member search failed through the BFF.');
    const invitedMember = memberList.body.members.find((item) => item.email === invitedEmail);
    assert.ok(invitedMember, 'Accepted invitation did not create a visible member.');
    const forbiddenOwnerUpdate = await request('PATCH', `/api/bff/tenant/members/${invitedMember.id}`, { role: 'owner' });
    assert.equal(forbiddenOwnerUpdate.response.status, 400, 'The BFF allowed ownership assignment outside the transfer workflow.');
    const memberRole = await request('PATCH', `/api/bff/tenant/members/${invitedMember.id}`, { role: 'agent' });
    assert.equal(memberRole.response.status, 200, 'Member role update failed through the BFF.');
    const deactivateMember = await request('DELETE', `/api/bff/tenant/members/${invitedMember.id}`);
    assert.equal(deactivateMember.response.status, 204, 'Member deactivation failed through the BFF.');
    const reactivateMember = await request('PATCH', `/api/bff/tenant/members/${invitedMember.id}`, { is_active: true });
    assert.equal(reactivateMember.response.status, 200, 'Member reactivation failed through the BFF.');

    const revokedInvitation = await request('POST', '/api/bff/tenant/invitations', { email: revokedInviteEmail, role: 'agent', expires_in_hours: 24 });
    assert.equal(revokedInvitation.response.status, 201, 'Second invitation creation failed.');
    await sql`UPDATE tenant_invitations SET status = 'expired', expires_at = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE id = ${revokedInvitation.body.invitation.id}`;
    const resentInvitation = await request('POST', `/api/bff/tenant/invitations/${revokedInvitation.body.invitation.id}/resend`);
    assert.equal(resentInvitation.response.status, 200, 'Expired invitation resend failed through the BFF.');
    assert.equal(resentInvitation.body.invitation.status, 'pending', 'Resending an expired invitation did not reactivate it.');
    assert.ok(new Date(resentInvitation.body.invitation.expires_at).getTime() > Date.now(), 'Resending an expired invitation did not issue a future expiry.');
    assert.equal('invitation_token' in resentInvitation.body.invitation, false, 'Invitation resend exposed a raw token.');
    const revokeInvitation = await request('DELETE', `/api/bff/tenant/invitations/${revokedInvitation.body.invitation.id}`);
    assert.equal(revokeInvitation.response.status, 204, 'Invitation revocation failed through the BFF.');

    const oldRefresh = cookies.get('ai_saas_refresh');
    const refresh = await request('POST', '/api/bff/auth/refresh');
    assert.equal(refresh.response.status, 200, 'BFF refresh rotation failed.');
    assert.notEqual(cookies.get('ai_saas_refresh'), oldRefresh, 'Refresh token was not rotated.');

    const sessions = await request('GET', '/api/bff/account/sessions');
    assert.equal(sessions.response.status, 200, 'Session listing through the BFF failed.');
    const currentSession = sessions.body.sessions.find((item) => item.is_current);
    assert.ok(currentSession, 'The BFF did not identify the current refresh session.');
    assert.equal(currentSession.device_name, 'Chrome on Windows', 'The current session device was not identified.');
    assert.equal('jti' in currentSession, false, 'The BFF exposed an internal refresh-token identifier.');

    const dashboard = await request('GET', '/dashboard');
    assert.equal(dashboard.response.status, 200, 'Authenticated dashboard request failed.');
    assert.match(dashboard.body, /BFF Acceptance Company Updated/, 'Dashboard did not render the updated tenant.');

    const revokeCurrent = await request('DELETE', `/api/bff/account/sessions/${currentSession.id}`);
    assert.equal(revokeCurrent.response.status, 200, 'Current-session revocation failed.');
    assert.equal(revokeCurrent.body.current_session_revoked, true, 'Current-session revocation was not identified.');
    assert.equal(cookies.has('ai_saas_access'), false, 'Access cookie remained after current-session revocation.');
    assert.equal(cookies.has('ai_saas_refresh'), false, 'Refresh cookie remained after current-session revocation.');

    const revokedSession = await request('GET', '/api/bff/auth/session');
    assert.equal(revokedSession.response.status, 401, 'A revoked current session was still accepted.');

    const secondLogin = await request('POST', '/api/bff/auth/login', { email, password });
    assert.equal(secondLogin.response.status, 200, 'Sign-in after current-session revocation failed.');

    const logout = await request('POST', '/api/bff/auth/logout');
    assert.equal(logout.response.status, 204, 'BFF logout failed.');
    assert.equal(cookies.has('ai_saas_access'), false, 'Access cookie remained after logout.');
    assert.equal(cookies.has('ai_saas_refresh'), false, 'Refresh cookie remained after logout.');

    const expiredSession = await request('GET', '/api/bff/auth/session');
    assert.equal(expiredSession.response.status, 401, 'Logged-out session was still accepted.');

    const ownershipLogin = await request('POST', '/api/bff/auth/login', { email, password });
    assert.equal(ownershipLogin.response.status, 200, 'Owner could not sign in for ownership transfer.');
    const ownership = await request('POST', `/api/bff/tenant/members/${invitedMember.id}/transfer-ownership`);
    assert.equal(ownership.response.status, 200, `Ownership transfer failed: ${JSON.stringify(ownership.body)}`);
    assert.equal(ownership.body.authentication_required, true, 'Ownership transfer did not require fresh authentication.');
    assert.equal(cookies.has('ai_saas_access'), false, 'Access cookie remained after ownership transfer.');
    assert.equal(cookies.has('ai_saas_refresh'), false, 'Refresh cookie remained after ownership transfer.');
    const previousOwnerSession = await request('GET', '/api/bff/auth/session');
    assert.equal(previousOwnerSession.response.status, 401, 'Previous owner session remained active after ownership transfer.');
    const newOwnerLogin = await request('POST', '/api/bff/auth/login', { email: invitedEmail, password });
    assert.equal(newOwnerLogin.response.status, 200, 'New owner could not sign in.');
    assert.equal(newOwnerLogin.body.user.role, 'owner', 'Transferred member did not receive the owner role.');
    await request('POST', '/api/bff/auth/logout');
    console.log('Dashboard BFF authentication, tenant-profile, team-management, and API-key acceptance verification passed.');
  } finally {
    await sql.begin(async (tx) => {
      await tx`SELECT set_config('app.security_record_maintenance', 'on', true)`;
      await tx`DELETE FROM tenants WHERE domain = ${domain}`;
    }).catch(() => undefined);
    await sql.end();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
