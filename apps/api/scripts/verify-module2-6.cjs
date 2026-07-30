const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const postgres = require('postgres');
const Redis = require('ioredis');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.REQUIRE_EMAIL_VERIFICATION = 'true';
const { app } = require('../dist/app.js');
const { generateTotpCode } = require('../dist/security/totp.js');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
const { closeDbClient } = require('@ai-saas/shared');

function assert(value, message) { if (!value) throw new Error(message); }
async function responseBody(response) { if (response.status === 204) return null; const text = await response.text(); return text ? JSON.parse(text) : null; }
async function clearRateLimits(redis) { let cursor = '0'; do { const result = await redis.scan(cursor, 'MATCH', 'ratelimit:*', 'COUNT', 100); cursor = result[0]; if (result[1].length) await redis.del(...result[1]); } while (cursor !== '0'); }

async function verify() {
  for (const name of ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'REDIS_URL']) if (!process.env[name]) throw new Error(`${name} is required.`);
  const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const appSql = postgres(process.env.DATABASE_URL, { max: 1 });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  const suffix = crypto.randomBytes(6).toString('hex');
  const email = `security-${suffix}@example.test`;
  const initialPassword = 'Initial-password-123';
  const resetPassword = 'Reset-password-456';
  const finalPassword = 'Final-password-789';
  let tenantId;
  let userId;
  let server;

  try {
    const migrations = await adminSql`SELECT name FROM schema_migrations WHERE name = '0005_account_security_recovery.sql'`;
    assert(migrations.length === 1, 'Module 2.6 migration is not applied.');
    await clearRateLimits(redis);
    server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const request = async (method, route, options = {}) => {
      const headers = { ...(options.headers || {}) }; if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${baseUrl}${route}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
      return { response, body: await responseBody(response) };
    };

    const registration = await request('POST', '/api/v1/auth/register', { body: { company_name: 'Module 2.6 Security', domain: `security-${suffix}.test`, vertical: 'services', full_name: 'Security Owner', email, password: initialPassword } });
    assert(registration.response.status === 201, `Registration failed: ${JSON.stringify(registration.body)}`);
    tenantId = registration.body.tenant.id; userId = registration.body.user.id;
    assert(registration.body.email_verification.verification_token, 'Development verification token was not returned.');
    const blockedUnverified = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${registration.body.access_token}` } });
    assert(blockedUnverified.response.status === 403, 'Unverified email accessed a protected endpoint.');
    const resendVerification = await request('POST', '/api/v1/auth/resend-verification', { body: { email } });
    assert(resendVerification.response.status === 202 && resendVerification.body.verification_token, 'Public verification resend failed.');
    const verificationToken = resendVerification.body.verification_token;
    const verifyEmail = await request('POST', '/api/v1/auth/verify-email', { body: { token: verificationToken } });
    assert(verifyEmail.response.status === 204, 'Email verification failed.');
    const verifyReuse = await request('POST', '/api/v1/auth/verify-email', { body: { token: verificationToken } });
    assert(verifyReuse.response.status === 400, 'Email verification token was reusable.');

    const missingReset = await request('POST', '/api/v1/auth/forgot-password', { body: { email: `missing-${suffix}@example.test` } });
    assert(missingReset.response.status === 202 && missingReset.body.accepted, 'Forgot-password leaked account existence.');
    const forgot = await request('POST', '/api/v1/auth/forgot-password', { body: { email } });
    assert(forgot.response.status === 202 && forgot.body.reset_token, 'Password-reset request failed.');
    const reset = await request('POST', '/api/v1/auth/reset-password', { body: { token: forgot.body.reset_token, password: resetPassword } });
    assert(reset.response.status === 204, 'Password reset failed.');
    const resetReuse = await request('POST', '/api/v1/auth/reset-password', { body: { token: forgot.body.reset_token, password: resetPassword } });
    assert(resetReuse.response.status === 400, 'Password-reset token was reusable.');
    const oldLogin = await request('POST', '/api/v1/auth/login', { body: { email, password: initialPassword } });
    assert(oldLogin.response.status === 401, 'Old password remained valid after reset.');
    const login = await request('POST', '/api/v1/auth/login', { body: { email, password: resetPassword } });
    assert(login.response.status === 200 && login.body.access_token, 'Login with reset password failed.');
    const initialSecurityProfile = await request('GET', '/api/v1/auth/security-profile', { headers: { Authorization: `Bearer ${login.body.access_token}` } });
    assert(initialSecurityProfile.response.status === 200 && initialSecurityProfile.body.email_verified === true && initialSecurityProfile.body.mfa_enabled === false, 'Security profile did not report the initial account state.');

    const activeRefreshHash = crypto.createHash('sha256').update(login.body.refresh_token).digest('hex');
    const activeSession = await adminSql`SELECT id FROM refresh_tokens WHERE token_hash = ${activeRefreshHash}`;
    const sessions = await request('GET', '/api/v1/auth/sessions', { headers: { Authorization: `Bearer ${login.body.access_token}` } });
    assert(sessions.response.status === 200 && sessions.body.sessions.length >= 2, 'Session listing failed.');
    const revoke = await request('DELETE', `/api/v1/auth/sessions/${activeSession[0].id}`, { headers: { Authorization: `Bearer ${login.body.access_token}` } });
    assert(revoke.response.status === 204, 'Remote session revocation failed.');
    const revokedRefresh = await request('POST', '/api/v1/auth/refresh', { body: { refresh_token: login.body.refresh_token } });
    assert(revokedRefresh.response.status === 401, 'Revoked session refresh token was accepted.');

    const change = await request('POST', '/api/v1/auth/change-password', { headers: { Authorization: `Bearer ${login.body.access_token}` }, body: { current_password: resetPassword, new_password: finalPassword } });
    assert(change.response.status === 204, 'Authenticated password change failed.');
    const staleAfterChange = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${login.body.access_token}` } });
    assert(staleAfterChange.response.status === 401, 'Password change did not invalidate the access token.');
    await clearRateLimits(redis);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const failed = await request('POST', '/api/v1/auth/login', { body: { email, password: 'Wrong-password-000' } });
      assert(failed.response.status === 401, `Failed login attempt ${attempt} returned an unexpected status.`);
    }
    const locked = await request('POST', '/api/v1/auth/login', { body: { email, password: finalPassword } });
    assert(locked.response.status === 401 && /locked/i.test(locked.body.error), 'Account lockout did not block the correct password.');
    await adminSql`UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ${userId}`;
    await clearRateLimits(redis);

    const cleanLogin = await request('POST', '/api/v1/auth/login', { body: { email, password: finalPassword } });
    assert(cleanLogin.response.status === 200, 'Account did not recover after lockout was cleared.');
    const mfaSetup = await request('POST', '/api/v1/auth/mfa/setup', { headers: { Authorization: `Bearer ${cleanLogin.body.access_token}` } });
    assert(mfaSetup.response.status === 200 && mfaSetup.body.secret, 'Tenant-user MFA setup failed.');
    const mfaConfirm = await request('POST', '/api/v1/auth/mfa/confirm', { headers: { Authorization: `Bearer ${cleanLogin.body.access_token}` }, body: { code: generateTotpCode(mfaSetup.body.secret) } });
    assert(mfaConfirm.response.status === 204, 'Tenant-user MFA confirmation failed.');
    const mfaLogin = await request('POST', '/api/v1/auth/login', { body: { email, password: finalPassword } });
    assert(mfaLogin.response.status === 200 && mfaLogin.body.mfa_required, 'MFA-enabled login issued tokens before MFA.');
    const wrongMfa = await request('POST', '/api/v1/auth/mfa/verify-login', { body: { challenge_token: mfaLogin.body.challenge_token, code: '000000' } });
    assert(wrongMfa.response.status === 401, 'Invalid tenant MFA code was accepted.');
    const validCode = generateTotpCode(mfaSetup.body.secret);
    const verifiedMfa = await request('POST', '/api/v1/auth/mfa/verify-login', { body: { challenge_token: mfaLogin.body.challenge_token, code: validCode } });
    assert(verifiedMfa.response.status === 200 && verifiedMfa.body.access_token, 'Tenant MFA login failed.');
    const enabledSecurityProfile = await request('GET', '/api/v1/auth/security-profile', { headers: { Authorization: `Bearer ${verifiedMfa.body.access_token}` } });
    assert(enabledSecurityProfile.response.status === 200 && enabledSecurityProfile.body.mfa_enabled === true, 'Security profile did not report enabled MFA.');
    const reusedMfa = await request('POST', '/api/v1/auth/mfa/verify-login', { body: { challenge_token: mfaLogin.body.challenge_token, code: validCode } });
    assert(reusedMfa.response.status === 401, 'Tenant MFA challenge was reusable.');
    const disableMfa = await request('DELETE', '/api/v1/auth/mfa', { headers: { Authorization: `Bearer ${verifiedMfa.body.access_token}` }, body: { password: finalPassword, code: generateTotpCode(mfaSetup.body.secret) } });
    assert(disableMfa.response.status === 204, 'Tenant-user MFA disable failed.');
    const postMfaLogin = await request('POST', '/api/v1/auth/login', { body: { email, password: finalPassword } });
    assert(postMfaLogin.response.status === 200 && postMfaLogin.body.access_token && !postMfaLogin.body.mfa_required, 'Login still required MFA after disable.');
    const disabledSecurityProfile = await request('GET', '/api/v1/auth/security-profile', { headers: { Authorization: `Bearer ${postMfaLogin.body.access_token}` } });
    assert(disabledSecurityProfile.response.status === 200 && disabledSecurityProfile.body.mfa_enabled === false, 'Security profile did not report disabled MFA.');
    const events = await request('GET', '/api/v1/auth/security-events', { headers: { Authorization: `Bearer ${postMfaLogin.body.access_token}` } });
    assert(events.response.status === 200 && events.body.events.some((event) => event.event_type === 'password.reset_completed'), 'Password-reset security event is missing.');
    assert(events.body.events.some((event) => event.event_type === 'mfa.enabled'), 'MFA security event is missing.');

    const noContextOutbox = await appSql`SELECT id FROM email_outbox`;
    assert(noContextOutbox.length === 0, 'Email outbox rows were visible without tenant RLS context.');
    const outboxCount = await appSql.begin(async (sql) => { await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`; const rows = await sql`SELECT COUNT(*) AS count FROM email_outbox`; return Number(rows[0].count); });
    assert(outboxCount >= 2, 'Verification and password-reset messages were not queued.');

    console.log('Module 2.6 account security and recovery verification passed.');
  } finally {
    if (tenantId) await adminSql.begin(async (sql) => {
      await sql`SELECT set_config('app.security_record_maintenance', 'on', true)`;
      await sql`DELETE FROM tenants WHERE id = ${tenantId}`;
    }).catch(() => undefined);
    await clearRateLimits(redis).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([adminSql.end(), appSql.end(), redis.quit().catch(() => redis.disconnect()), closeDbClient(), closeRateLimiterRedis()]);
  }
}

verify().catch((error) => { console.error('Module 2.6 verification failed:', error.message); process.exit(1); });
