import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import postgres from 'postgres';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDirectory, '../../../.env') });

const baseUrl = process.env.DASHBOARD_TEST_URL || 'http://127.0.0.1:3000';
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const domain = `bff-${suffix}.example.test`;
const email = `bff-${suffix}@example.test`;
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
    assert.match(dashboard.body, /BFF Acceptance Company/, 'Dashboard did not render the authenticated tenant.');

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
    console.log('Dashboard BFF authentication acceptance verification passed.');
  } finally {
    await sql`DELETE FROM tenants WHERE domain = ${domain}`.catch(() => undefined);
    await sql.end();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
