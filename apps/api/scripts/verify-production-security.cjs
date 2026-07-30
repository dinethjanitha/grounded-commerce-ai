const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');
const Redis = require('ioredis');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.RESEND_API_KEY = '';

const { app } = require('../dist/app.js');
const { encryptSecret } = require('../dist/security/secret-encryption.js');
const { generateTotpCode } = require('../dist/security/totp.js');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
const { closeDbClient } = require('@ai-saas/shared');

function assert(condition, message) { if (!condition) throw new Error(message); }
async function responseBody(response) { if (response.status === 204) return null; const text = await response.text(); return text ? JSON.parse(text) : null; }
async function clearRateLimits(redis) {
  let cursor = '0';
  do {
    const result = await redis.scan(cursor, 'MATCH', 'ratelimit:*', 'COUNT', 100);
    cursor = result[0];
    if (result[1].length) await redis.del(...result[1]);
  } while (cursor !== '0');
}

async function verify() {
  for (const name of ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'REDIS_URL']) if (!process.env[name]) throw new Error(`${name} is required.`);
  const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const appSql = postgres(process.env.DATABASE_URL, { max: 1 });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  const email = 'platform-security-verifier@local.test';
  const initialPassword = 'Platform-Security-Initial-Password-123';
  const resetPassword = 'Platform-Security-Reset-Password-456';
  const finalPassword = 'Platform-Security-Final-Password-789';
  const mfaSecret = 'JBSWY3DPEHPK3PXP';
  let adminId;
  let server;

  try {
    const applied = await adminSql`SELECT 1 FROM schema_migrations WHERE name = '0009_production_security_hardening.sql'`;
    assert(applied.length === 1, 'Migration 0009 is not applied. Run npm.cmd run db:migrate first.');
    const hash = await bcrypt.hash(initialPassword, 12);
    const protectedSecret = encryptSecret(mfaSecret);
    const admins = await adminSql`
      INSERT INTO platform_admins
        (email, password_hash, full_name, role, mfa_secret, is_active, mfa_reset_required, failed_login_attempts, locked_until, password_changed_at)
      VALUES (${email}, ${hash}, 'Platform Security Verifier', 'support', ${protectedSecret}, TRUE, FALSE, 5, CURRENT_TIMESTAMP - INTERVAL '1 minute', CURRENT_TIMESTAMP)
      ON CONFLICT (LOWER(email)) DO UPDATE SET password_hash = EXCLUDED.password_hash,
        mfa_secret = EXCLUDED.mfa_secret, is_active = TRUE, mfa_reset_required = FALSE,
        failed_login_attempts = 5, locked_until = CURRENT_TIMESTAMP - INTERVAL '1 minute',
        auth_version = platform_admins.auth_version + 1, updated_at = CURRENT_TIMESTAMP
      RETURNING id
    `;
    adminId = admins[0].id;
    await adminSql`DELETE FROM platform_auth_tokens WHERE platform_admin_id = ${adminId}`;
    await adminSql`DELETE FROM platform_refresh_tokens WHERE platform_admin_id = ${adminId}`;
    await adminSql`DELETE FROM platform_mfa_challenges WHERE platform_admin_id = ${adminId}`;
    await clearRateLimits(redis);

    server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (method, route, options = {}) => {
      const headers = { ...(options.headers || {}), 'User-Agent': options.userAgent || 'Module-2.8-Verifier/1.0', 'X-Request-ID': 'module-2.8-verification' };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${baseUrl}${route}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
      return { response, body: await responseBody(response) };
    };
    const authenticate = async (password, userAgent) => {
      await clearRateLimits(redis);
      const login = await request('POST', '/api/v1/platform/auth/login', { body: { email, password }, userAgent });
      assert(login.response.status === 200 && login.body.challenge_token, `Platform login failed: ${JSON.stringify(login.body)}`);
      const mfa = await request('POST', '/api/v1/platform/auth/verify-mfa', { body: { challenge_token: login.body.challenge_token, code: generateTotpCode(mfaSecret) }, userAgent });
      assert(mfa.response.status === 200 && mfa.body.access_token && mfa.body.refresh_token, `Platform MFA failed: ${JSON.stringify(mfa.body)}`);
      return mfa.body;
    };

    const expiredWindowFailure = await request('POST', '/api/v1/platform/auth/login', { body: { email, password: 'wrong-password' } });
    assert(expiredWindowFailure.response.status === 401, 'Expired lockout test request was accepted.');
    const resetCounter = await adminSql`SELECT failed_login_attempts, locked_until FROM platform_admins WHERE id = ${adminId}`;
    assert(Number(resetCounter[0].failed_login_attempts) === 1 && !resetCounter[0].locked_until, 'Expired lockout did not start a fresh failure window.');

    await adminSql`UPDATE platform_admins SET failed_login_attempts = 0, locked_until = NULL WHERE id = ${adminId}`;
    await clearRateLimits(redis);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failure = await request('POST', '/api/v1/platform/auth/login', { body: { email, password: 'wrong-password' } });
      assert(failure.response.status === 401, `Failed-login attempt ${attempt + 1} was accepted.`);
    }
    await clearRateLimits(redis);
    const blocked = await request('POST', '/api/v1/platform/auth/login', { body: { email, password: initialPassword } });
    assert(blocked.response.status === 401 && /temporarily locked/i.test(blocked.body.error), 'Platform account did not lock after five failures.');

    const forgot = await request('POST', '/api/v1/platform/auth/forgot-password', { body: { email } });
    assert(forgot.response.status === 202 && forgot.body.reset_token, 'Development password recovery did not issue a token.');
    const outbox = await adminSql`SELECT id FROM platform_email_outbox WHERE recipient = ${email} AND template = 'platform_password_reset' ORDER BY created_at DESC LIMIT 1`;
    assert(outbox.length === 1, 'Password recovery was not durably queued.');
    await appSql`SELECT complete_platform_email_outbox(${outbox[0].id}, FALSE, NULL, 'verification retry')`;
    const retry = await adminSql`SELECT attempts, next_attempt_at, locked_at FROM platform_email_outbox WHERE id = ${outbox[0].id}`;
    assert(Number(retry[0].attempts) >= 1 && retry[0].next_attempt_at && !retry[0].locked_at, 'Email retry completion did not schedule another attempt.');

    const reset = await request('POST', '/api/v1/platform/auth/reset-password', { body: { token: forgot.body.reset_token, password: resetPassword } });
    assert(reset.response.status === 204, `Password reset failed: ${JSON.stringify(reset.body)}`);
    const reused = await request('POST', '/api/v1/platform/auth/reset-password', { body: { token: forgot.body.reset_token, password: resetPassword } });
    assert(reused.response.status === 400, 'Password-reset token was reusable.');

    const first = await authenticate(resetPassword, 'Security-Verifier-First-Device');
    const second = await authenticate(resetPassword, 'Security-Verifier-Second-Device');
    const firstHeaders = { Authorization: `Bearer ${first.access_token}` };
    const secondHeaders = { Authorization: `Bearer ${second.access_token}` };
    const sessions = await request('GET', '/api/v1/platform/security/sessions', { headers: firstHeaders });
    assert(sessions.response.status === 200 && sessions.body.sessions.length === 2, 'Platform device inventory did not return both active sessions.');
    assert(sessions.body.sessions.every((session) => session.ip_address && session.user_agent && session.device_name), 'Platform sessions are missing device metadata.');
    const secondJti = jwt.decode(second.refresh_token).jti;
    const secondSession = sessions.body.sessions.find((session) => session.jti === secondJti);
    const revoke = await request('DELETE', `/api/v1/platform/security/sessions/${secondSession.id}`, { headers: firstHeaders });
    assert(revoke.response.status === 200, 'Individual platform session revocation failed.');
    const invalidatedSecond = await request('GET', '/api/v1/platform/security/profile', { headers: secondHeaders });
    assert(invalidatedSecond.response.status === 401, 'Revoked platform access token remained usable.');

    const change = await request('POST', '/api/v1/platform/security/change-password', { headers: firstHeaders, body: { current_password: resetPassword, new_password: finalPassword } });
    assert(change.response.status === 204, `Platform password change failed: ${JSON.stringify(change.body)}`);
    const invalidatedFirst = await request('GET', '/api/v1/platform/security/profile', { headers: firstHeaders });
    assert(invalidatedFirst.response.status === 401, 'Password change did not immediately revoke the current access token.');

    const finalSession = await authenticate(finalPassword, 'Security-Verifier-Final-Device');
    const finalHeaders = { Authorization: `Bearer ${finalSession.access_token}` };
    const events = await request('GET', '/api/v1/platform/security/events', { headers: finalHeaders });
    assert(events.response.status === 200 && events.body.events.some((event) => event.event_type === 'password.change'), 'Platform security activity is incomplete.');
    const logoutAll = await request('POST', '/api/v1/platform/security/logout-all', { headers: finalHeaders });
    assert(logoutAll.response.status === 204, 'Platform logout-all failed.');
    const invalidatedFinal = await request('GET', '/api/v1/platform/security/profile', { headers: finalHeaders });
    assert(invalidatedFinal.response.status === 401, 'Logout-all did not invalidate the current access token.');

    const stored = await adminSql`SELECT mfa_secret FROM platform_admins WHERE id = ${adminId}`;
    assert(stored[0].mfa_secret !== mfaSecret && stored[0].mfa_secret.split('.').length === 3, 'Platform MFA secret is not encrypted at rest.');
    const eventRows = await adminSql`SELECT id FROM platform_auth_events WHERE platform_admin_id = ${adminId} ORDER BY created_at DESC LIMIT 1`;
    let appendOnlyBlocked = false;
    try { await adminSql`UPDATE platform_auth_events SET event_type = 'tampered' WHERE id = ${eventRows[0].id}`; }
    catch (error) { appendOnlyBlocked = /append-only/i.test(error.message); }
    assert(appendOnlyBlocked, 'Database allowed mutation of a platform security event.');

    console.log('Module 2.8 production security verification passed.');
  } finally {
    if (adminId) {
      await adminSql`UPDATE platform_admins SET is_active = FALSE, auth_version = auth_version + 1 WHERE id = ${adminId}`.catch(() => undefined);
      await adminSql`DELETE FROM platform_auth_tokens WHERE platform_admin_id = ${adminId}`.catch(() => undefined);
      await adminSql`DELETE FROM platform_refresh_tokens WHERE platform_admin_id = ${adminId}`.catch(() => undefined);
      await adminSql`DELETE FROM platform_mfa_challenges WHERE platform_admin_id = ${adminId}`.catch(() => undefined);
      await adminSql`DELETE FROM platform_email_outbox WHERE recipient = ${email}`.catch(() => undefined);
    }
    await clearRateLimits(redis).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([adminSql.end(), appSql.end(), redis.quit().catch(() => redis.disconnect()), closeDbClient(), closeRateLimiterRedis()]);
  }
}

verify().catch((error) => { console.error('Module 2.8 production security verification failed:', error.message); process.exit(1); });
