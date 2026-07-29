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
const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const email = `platform-bff-${suffix}@example.test`;
const password = 'Platform-BFF-Password-12345';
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
    const tenantRows = await sql`
      INSERT INTO tenants (name, domain, vertical, plan_tier, monthly_message_quota, settings, custom_branding)
      VALUES ('Platform Directory Acceptance', ${`platform-directory-${suffix}.example.test`}, 'services', 'pro', 10000, ${sql.json({ timezone: 'Asia/Colombo', locale: 'en-GB' })}, ${sql.json({})})
      RETURNING id
    `;
    tenantId = tenantRows[0].id;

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

    const platformPage = await request('GET', '/platform');
    assert.equal(platformPage.response.status, 200, 'Authenticated platform page failed.');
    assert.match(platformPage.body, new RegExp(email), 'The protected platform page did not render the administrator identity.');
    const tenantDirectoryPage = await request('GET', '/platform/tenants');
    assert.equal(tenantDirectoryPage.response.status, 200, 'The protected tenant directory page failed.');
    const tenantDetailPage = await request('GET', `/platform/tenants/${tenantId}`);
    assert.equal(tenantDetailPage.response.status, 200, 'The protected tenant detail page failed.');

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

    await sql`UPDATE platform_admins SET role = 'support', auth_version = auth_version + 1 WHERE id = ${adminId}`;
    const supportLogin = await request('POST', '/api/bff/platform/auth/login', { email, password });
    assert.equal(supportLogin.response.status, 200, 'The support-role authorization check could not reach MFA.');
    const supportVerification = await request('POST', '/api/bff/platform/auth/verify-mfa', { code: generateTotpCode(mfaSecret) });
    assert.equal(supportVerification.response.status, 403, 'A support-role account established a superadmin console session.');
    assert.equal([...cookies.keys()].some((name) => name.startsWith('ai_saas_platform_')), false, 'Rejected support access retained platform cookies.');

    console.log('Dashboard platform-auth and read-only tenant-directory BFF acceptance verification passed.');
  } finally {
    if (tenantId) await sql`DELETE FROM tenants WHERE id = ${tenantId}`.catch(() => undefined);
    if (adminId) await sql`DELETE FROM platform_admins WHERE id = ${adminId}`.catch(() => undefined);
    await sql.end();
    redis.disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
