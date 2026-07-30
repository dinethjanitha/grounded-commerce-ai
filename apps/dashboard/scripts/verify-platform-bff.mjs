import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import Redis from 'ioredis';
import postgres from 'postgres';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDirectory, '../../../.env') });

const baseUrl = process.env.DASHBOARD_TEST_URL || 'http://127.0.0.1:3000';
const apiBaseUrl = process.env.API_TEST_URL || 'http://127.0.0.1:4000';
const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const email = `platform-bff-${suffix}@example.test`;
const supportEmail = `platform-support-bff-${suffix}@example.test`;
const ownerEmail = `tenant-owner-${suffix}@example.test`;
const password = 'Platform-BFF-Password-12345';
const ownerPassword = 'Tenant-BFF-Password-12345';
const mfaSecret = 'JBSWY3DPEHPK3PXP';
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

async function apiRequest(method, pathname, body, headers = {}) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const responseBody = response.status === 204 ? null : await response.json().catch(() => null);
  return { response, body: responseBody };
}

function base32Decode(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of value.replace(/=+$/g, '').toUpperCase()) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}

function generateTotpCode(secret, now = Date.now()) {
  const counter = Math.floor(now / 30_000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, '0');
}

async function clearPlatformAuthRateLimits(redis) {
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'ratelimit:platform-auth:*', 'COUNT', 100);
    cursor = nextCursor;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== '0');
}

async function main() {
  if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL is required for platform acceptance cleanup.');
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL is required for isolated platform authentication acceptance.');
  const sql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  let adminId;
  let supportId;
  let tenantId;
  try {
    await clearPlatformAuthRateLimits(redis);
    const passwordHash = await bcrypt.hash(password, 12);
    const rows = await sql`
      INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret)
      VALUES (${email}, ${passwordHash}, 'Platform BFF Acceptance', 'superadmin', ${mfaSecret})
      RETURNING id
    `;
    adminId = rows[0].id;
    const supportRows = await sql`
      INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret)
      VALUES (${supportEmail}, ${passwordHash}, 'Platform Support BFF Acceptance', 'support', ${mfaSecret})
      RETURNING id
    `;
    supportId = supportRows[0].id;
    const tenantRows = await sql`
      INSERT INTO tenants (name, domain, vertical, plan_tier, monthly_message_quota, settings, custom_branding)
      VALUES ('Platform Directory Acceptance', ${`platform-directory-${suffix}.example.test`}, 'services', 'pro', 10000, ${sql.json({ timezone: 'Asia/Colombo', locale: 'en-GB' })}, ${sql.json({})})
      RETURNING id
    `;
    tenantId = tenantRows[0].id;
    const ownerPasswordHash = await bcrypt.hash(ownerPassword, 12);
    await sql`
      INSERT INTO users (tenant_id, email, password_hash, full_name, role, email_verified_at)
      VALUES (${tenantId}, ${ownerEmail}, ${ownerPasswordHash}, 'Lifecycle Test Owner', 'owner', CURRENT_TIMESTAMP)
    `;

    const protectedBeforeLogin = await request('GET', '/platform', undefined, { redirect: 'manual' });
    assert.equal(protectedBeforeLogin.response.status, 307, 'Unauthenticated platform access was not redirected.');
    assert.equal(protectedBeforeLogin.response.headers.get('location'), '/platform/login', 'Unauthenticated platform access redirected to the wrong page.');
    const protectedApiBeforeLogin = await request('GET', '/api/bff/platform/tenants');
    assert.equal(protectedApiBeforeLogin.response.status, 401, 'Unauthenticated tenant-directory BFF access was accepted.');

    const login = await request('POST', '/api/bff/platform/auth/login', { email, password });
    assert.equal(login.response.status, 200, `Platform login failed: ${JSON.stringify(login.body)}`);
    assert.deepEqual(login.body, { mfa_required: true }, 'The platform BFF exposed its MFA challenge.');
    assert.ok(cookies.has('ai_saas_platform_mfa_challenge'), 'The platform MFA challenge cookie was not set.');
    assert.ok(login.setCookies.some((value) => /ai_saas_platform_mfa_challenge=/.test(value) && /HttpOnly/i.test(value)), 'The MFA challenge cookie was not HttpOnly.');
    assert.equal([...cookies.keys()].some((name) => /^ai_saas_(access|refresh|profile)$/.test(name)), false, 'Platform login wrote tenant-auth cookies.');

    const wrongMfa = await request('POST', '/api/bff/platform/auth/verify-mfa', { code: '000000' });
    assert.equal(wrongMfa.response.status, 401, 'An invalid platform MFA code was accepted.');
    const verification = await request('POST', '/api/bff/platform/auth/verify-mfa', { code: generateTotpCode(mfaSecret) });
    assert.equal(verification.response.status, 200, `Platform MFA verification failed: ${JSON.stringify(verification.body)}`);
    assert.equal(verification.body.admin.email, email, 'The BFF returned the wrong platform administrator.');
    assert.equal(verification.body.admin.role, 'superadmin', 'The BFF returned the wrong platform role.');
    assert.equal('access_token' in verification.body, false, 'The platform BFF exposed an access token.');
    assert.equal('refresh_token' in verification.body, false, 'The platform BFF exposed a refresh token.');
    for (const name of ['ai_saas_platform_access', 'ai_saas_platform_refresh', 'ai_saas_platform_profile']) assert.ok(cookies.has(name), `${name} cookie was not set.`);
    assert.equal(cookies.has('ai_saas_platform_mfa_challenge'), false, 'The MFA challenge remained after verification.');
    assert.ok(verification.setCookies.filter((value) => /ai_saas_platform_(access|refresh|profile)=/.test(value)).every((value) => /HttpOnly/i.test(value)), 'Platform session cookies were not HttpOnly.');

    const session = await request('GET', '/api/bff/platform/auth/session');
    assert.equal(session.response.status, 200, 'Platform session resolution failed.');
    assert.equal(session.body.admin.id, adminId, 'Platform session resolved the wrong administrator.');

    const tenantList = await request('GET', `/api/bff/platform/tenants?search=${encodeURIComponent(`platform-directory-${suffix}`)}&page=1&limit=20`);
    assert.equal(tenantList.response.status, 200, `Platform tenant search failed through the BFF: ${JSON.stringify(tenantList.body)}`);
    assert.equal(tenantList.body.total, 1, 'Platform tenant search did not isolate the acceptance tenant.');
    assert.equal(tenantList.body.tenants[0].id, tenantId, 'Platform tenant search returned the wrong tenant.');
    assert.equal(tenantList.body.tenants[0].plan_tier, 'pro', 'Platform tenant search returned the wrong plan.');

    const tenantDetail = await request('GET', `/api/bff/platform/tenants/${tenantId}`);
    assert.equal(tenantDetail.response.status, 200, `Platform tenant detail failed through the BFF: ${JSON.stringify(tenantDetail.body)}`);
    assert.equal(tenantDetail.body.tenant.domain, `platform-directory-${suffix}.example.test`, 'Platform tenant detail returned the wrong company.');
    assert.equal(tenantDetail.body.tenant.settings.timezone, 'Asia/Colombo', 'Platform tenant detail omitted workspace settings.');
    assert.equal(Number(tenantDetail.body.tenant.active_api_key_count), 0, 'Platform tenant detail returned the wrong API-key usage.');
    const missingTenant = await request('GET', `/api/bff/platform/tenants/${crypto.randomUUID()}`);
    assert.equal(missingTenant.response.status, 404, 'A missing tenant did not return 404 through the BFF.');

    const ownerLogin = await apiRequest('POST', '/api/v1/auth/login', { email: ownerEmail, password: ownerPassword });
    assert.equal(ownerLogin.response.status, 200, `Lifecycle tenant owner could not sign in: ${JSON.stringify(ownerLogin.body)}`);
    const apiKey = await apiRequest('POST', '/api/v1/auth/api-keys', {
      name: 'Lifecycle acceptance key', permissions: ['config:read'], expires_in_days: 30,
    }, { Authorization: `Bearer ${ownerLogin.body.access_token}` });
    assert.equal(apiKey.response.status, 201, 'Lifecycle API key setup failed.');

    const planChange = await request('POST', `/api/bff/platform/tenants/${tenantId}/plan`, {
      plan_tier: 'enterprise', reason: 'Approved lifecycle acceptance upgrade',
    });
    assert.equal(planChange.response.status, 200, `Tenant plan change failed through the BFF: ${JSON.stringify(planChange.body)}`);
    assert.equal(planChange.body.tenant.plan_tier, 'enterprise', 'Tenant plan did not change to enterprise.');
    const staleOwnerAccess = await apiRequest('GET', '/api/v1/tenant', undefined, { Authorization: `Bearer ${ownerLogin.body.access_token}` });
    assert.equal(staleOwnerAccess.response.status, 401, 'Plan change did not invalidate the existing tenant access token.');
    const staleOwnerRefresh = await apiRequest('POST', '/api/v1/auth/refresh', { refresh_token: ownerLogin.body.refresh_token });
    assert.equal(staleOwnerRefresh.response.status, 401, 'Plan change did not invalidate the existing tenant refresh token.');

    const ownerRelogin = await apiRequest('POST', '/api/v1/auth/login', { email: ownerEmail, password: ownerPassword });
    assert.equal(ownerRelogin.response.status, 200, 'Tenant owner could not sign in after the plan change.');
    assert.equal(ownerRelogin.body.tenant.plan_tier, 'enterprise', 'Fresh tenant login did not receive the changed plan.');

    const suspension = await request('POST', `/api/bff/platform/tenants/${tenantId}/status`, {
      status: 'suspended', reason: 'Lifecycle acceptance security review',
    });
    assert.equal(suspension.response.status, 200, `Tenant suspension failed through the BFF: ${JSON.stringify(suspension.body)}`);
    assert.equal(suspension.body.tenant.status, 'suspended', 'Tenant did not enter suspended status.');
    const blockedAccess = await apiRequest('GET', '/api/v1/tenant', undefined, { Authorization: `Bearer ${ownerRelogin.body.access_token}` });
    assert.equal(blockedAccess.response.status, 403, 'Suspension did not block the current tenant access token.');
    const blockedRefresh = await apiRequest('POST', '/api/v1/auth/refresh', { refresh_token: ownerRelogin.body.refresh_token });
    assert.equal(blockedRefresh.response.status, 401, 'Suspension did not revoke the current tenant refresh session.');
    const blockedApiKey = await apiRequest('GET', '/api/v1/auth/api-key-context', undefined, { 'X-Tenant-Key': apiKey.body.api_key });
    assert.equal(blockedApiKey.response.status, 401, 'Suspension did not revoke the tenant API key.');
    const blockedLogin = await apiRequest('POST', '/api/v1/auth/login', { email: ownerEmail, password: ownerPassword });
    assert.equal(blockedLogin.response.status, 401, 'Suspended tenant login was accepted.');

    const reactivation = await request('POST', `/api/bff/platform/tenants/${tenantId}/status`, {
      status: 'active', reason: 'Lifecycle acceptance review completed',
    });
    assert.equal(reactivation.response.status, 200, `Tenant reactivation failed through the BFF: ${JSON.stringify(reactivation.body)}`);
    const recoveredLogin = await apiRequest('POST', '/api/v1/auth/login', { email: ownerEmail, password: ownerPassword });
    assert.equal(recoveredLogin.response.status, 200, 'Reactivated tenant could not sign in.');
    const stillRevokedApiKey = await apiRequest('GET', '/api/v1/auth/api-key-context', undefined, { 'X-Tenant-Key': apiKey.body.api_key });
    assert.equal(stillRevokedApiKey.response.status, 401, 'Reactivation restored a revoked API key.');

    const closure = await request('POST', `/api/bff/platform/tenants/${tenantId}/status`, {
      status: 'closed', reason: 'Lifecycle acceptance terminal closure',
    });
    assert.equal(closure.response.status, 200, `Tenant closure failed through the BFF: ${JSON.stringify(closure.body)}`);
    assert.equal(closure.body.tenant.status, 'closed', 'Tenant did not enter closed status.');
    const closedLogin = await apiRequest('POST', '/api/v1/auth/login', { email: ownerEmail, password: ownerPassword });
    assert.equal(closedLogin.response.status, 401, 'Closed tenant login was accepted.');
    const reopenClosed = await request('POST', `/api/bff/platform/tenants/${tenantId}/status`, {
      status: 'active', reason: 'This direct reopen must be rejected',
    });
    assert.equal(reopenClosed.response.status, 400, 'A closed tenant was reactivated through a direct BFF call.');
    const replanClosed = await request('POST', `/api/bff/platform/tenants/${tenantId}/plan`, {
      plan_tier: 'starter', reason: 'This closed-tenant plan change must be rejected',
    });
    assert.equal(replanClosed.response.status, 400, 'A closed tenant plan was changed through a direct BFF call.');

    const lifecycleDetail = await request('GET', `/api/bff/platform/tenants/${tenantId}`);
    assert.equal(lifecycleDetail.body.tenant.status, 'closed', 'Tenant detail did not retain terminal closure state.');
    const auditLogs = await request('GET', `/api/bff/platform/audit-logs?tenant_id=${tenantId}&page=1&limit=20`);
    assert.equal(auditLogs.response.status, 200, 'Tenant lifecycle audit lookup failed through the BFF.');
    for (const action of ['tenant.plan_changed', 'tenant.suspended', 'tenant.active', 'tenant.closed']) {
      assert.ok(auditLogs.body.audit_logs.some((entry) => entry.action === action && entry.reason), `Lifecycle audit log is missing ${action}.`);
    }
    const filteredAuditLogs = await request('GET', `/api/bff/platform/audit-logs?tenant_id=${tenantId}&actor_type=platform_admin&action=tenant.closed&search=terminal&page=1&limit=20`);
    assert.equal(filteredAuditLogs.response.status, 200, 'Filtered audit lookup failed through the BFF.');
    assert.ok(filteredAuditLogs.body.audit_logs.length >= 1 && filteredAuditLogs.body.audit_logs.every((entry) => entry.actor_type === 'platform_admin' && entry.action === 'tenant.closed'), 'Filtered audit lookup returned unrelated events.');
    assert.equal(filteredAuditLogs.body.audit_logs[0].tenant_name, 'Platform Directory Acceptance', 'Audit lookup did not resolve tenant context.');

    const platformPage = await request('GET', '/platform');
    assert.equal(platformPage.response.status, 200, 'Authenticated platform page failed.');
    assert.match(platformPage.body, new RegExp(email), 'The protected platform page did not render the administrator identity.');
    const tenantDirectoryPage = await request('GET', '/platform/tenants');
    assert.equal(tenantDirectoryPage.response.status, 200, 'The protected tenant directory page failed.');
    const tenantDetailPage = await request('GET', `/platform/tenants/${tenantId}`);
    assert.equal(tenantDetailPage.response.status, 200, 'The protected tenant detail page failed.');
    const auditPage = await request('GET', '/platform/audit-logs');
    assert.equal(auditPage.response.status, 200, 'The protected platform audit page failed.');
    const administratorsPage = await request('GET', '/platform/administrators');
    assert.equal(administratorsPage.response.status, 200, 'The protected platform administrators page failed.');

    const oldRefresh = cookies.get('ai_saas_platform_refresh');
    cookies.delete('ai_saas_platform_access');
    const refreshedSession = await request('GET', '/api/bff/platform/auth/session');
    assert.equal(refreshedSession.response.status, 200, 'Platform refresh rotation failed.');
    assert.notEqual(cookies.get('ai_saas_platform_refresh'), oldRefresh, 'The platform refresh token was not rotated.');

    const logout = await request('POST', '/api/bff/platform/auth/logout');
    assert.equal(logout.response.status, 204, 'Platform logout failed.');
    assert.equal([...cookies.keys()].some((name) => name.startsWith('ai_saas_platform_')), false, 'Platform cookies remained after logout.');
    const expiredSession = await request('GET', '/api/bff/platform/auth/session');
    assert.equal(expiredSession.response.status, 401, 'A logged-out platform session was still accepted.');

    await clearPlatformAuthRateLimits(redis);
    const supportLogin = await request('POST', '/api/bff/platform/auth/login', { email: supportEmail, password });
    assert.equal(supportLogin.response.status, 200, 'The support-role authorization check could not reach MFA.');
    const supportVerification = await request('POST', '/api/bff/platform/auth/verify-mfa', { code: generateTotpCode(mfaSecret) });
    assert.equal(supportVerification.response.status, 200, 'A support account could not establish a read-only platform session.');
    assert.equal(supportVerification.body.admin.role, 'support', 'The support session returned the wrong platform role.');
    const supportTenants = await request('GET', `/api/bff/platform/tenants?search=${encodeURIComponent(`platform-directory-${suffix}`)}`);
    assert.equal(supportTenants.response.status, 200, 'Support could not read the tenant directory.');
    const supportDetail = await request('GET', `/api/bff/platform/tenants/${tenantId}`);
    assert.equal(supportDetail.response.status, 200, 'Support could not read tenant details.');
    const supportPlan = await request('POST', `/api/bff/platform/tenants/${tenantId}/plan`, { plan_tier: 'starter', reason: 'Support mutation must be denied' });
    assert.equal(supportPlan.response.status, 403, 'Support changed a tenant plan.');
    const supportStaff = await request('GET', '/api/bff/platform/administrators');
    assert.equal(supportStaff.response.status, 403, 'Support accessed platform staff management.');
    const supportGlobalAudit = await request('GET', '/api/bff/platform/audit-logs?page=1&limit=10');
    assert.equal(supportGlobalAudit.response.status, 403, 'Support accessed global audit activity.');
    const supportAudit = await request('GET', `/api/bff/platform/audit-logs?tenant_id=${tenantId}&page=1&limit=10`);
    assert.equal(supportAudit.response.status, 200, 'Support could not read tenant-scoped audit activity.');
    const supportLogout = await request('POST', '/api/bff/platform/auth/logout');
    assert.equal(supportLogout.response.status, 204, 'Support logout failed.');

    console.log('Dashboard platform-auth, tenant-directory, and tenant-lifecycle BFF acceptance verification passed.');
  } finally {
    if (tenantId) await sql.begin(async (tx) => {
      await tx`SELECT set_config('app.security_record_maintenance', 'on', true)`;
      await tx`DELETE FROM tenants WHERE id = ${tenantId}`;
    }).catch(() => undefined);
    if (adminId || supportId) await sql`
      UPDATE platform_admins SET is_active = FALSE, auth_version = auth_version + 1
      WHERE id = ANY(${[adminId, supportId].filter(Boolean)})
    `.catch(() => undefined);
    await sql.end();
    redis.disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
