const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const postgres = require('postgres');
const Redis = require('ioredis');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');

const repositoryRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(repositoryRoot, '.env') });

const { app } = require('../dist/app.js');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
const { closeDbClient } = require('@ai-saas/shared');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function readResponse(response) {
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function clearRateLimits(redis) {
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'ratelimit:*', 'COUNT', 100);
    cursor = nextCursor;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== '0');
}

async function verifyModule2() {
  const required = ['MIGRATION_DATABASE_URL', 'REDIS_URL', 'JWT_SECRET'];
  for (const name of required) {
    if (!process.env[name]) throw new Error(`${name} is required.`);
  }

  const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  const suffix = crypto.randomBytes(6).toString('hex');
  const domain = `module2-${suffix}.test`;
  const adminEmail = `admin-${suffix}@example.test`;
  const agentEmail = `agent-${suffix}@example.test`;
  const password = 'Temporary-password-123';
  let tenantId;
  let server;

  try {
    await clearRateLimits(redis);
    server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const request = async (method, route, options = {}) => {
      const headers = { ...(options.headers || {}) };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
      return { response, body: await readResponse(response) };
    };

    const registration = await request('POST', '/api/v1/auth/register', {
      body: {
        company_name: 'Module 2 Verification',
        domain: domain.toUpperCase(),
        vertical: 'services',
        full_name: 'Module 2 Admin',
        email: adminEmail.toUpperCase(),
        password,
      },
    });
    assert(registration.response.status === 201, `Registration failed: ${JSON.stringify(registration.body)}`);
    tenantId = registration.body.tenant.id;
    assert(registration.body.user.email === adminEmail, 'Email normalization failed.');
    assert(registration.body.tenant.domain === domain, 'Domain normalization failed.');

    const accessPayload = jwt.verify(registration.body.access_token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: process.env.JWT_ISSUER,
      audience: process.env.JWT_AUDIENCE,
    });
    assert(accessPayload.tokenType === 'access', 'Access token type is incorrect.');
    assert(accessPayload.planTier === 'starter', 'Access token is missing the tenant plan.');

    const refreshAsAccess = await request('GET', '/api/v1/auth/api-keys', {
      headers: { Authorization: `Bearer ${registration.body.refresh_token}` },
    });
    assert(refreshAsAccess.response.status === 401, 'Refresh token was accepted as an access token.');

    const agentHash = await bcrypt.hash(password, 12);
    await adminSql`
      INSERT INTO users (tenant_id, email, password_hash, full_name, role)
      VALUES (${tenantId}, ${agentEmail}, ${agentHash}, 'Module 2 Agent', 'agent')
    `;

    const agentLogin = await request('POST', '/api/v1/auth/login', {
      body: { email: agentEmail, password },
    });
    assert(agentLogin.response.status === 200, 'Agent login failed.');

    const forbiddenKey = await request('POST', '/api/v1/auth/api-keys', {
      headers: { Authorization: `Bearer ${agentLogin.body.access_token}` },
      body: { name: 'Forbidden Agent Key' },
    });
    assert(forbiddenKey.response.status === 403, 'Agent was allowed to create an API key.');

    const createdKey = await request('POST', '/api/v1/auth/api-keys', {
      headers: { Authorization: `Bearer ${registration.body.access_token}` },
      body: {
        name: 'Module 2 Verification Key',
        permissions: ['chat:write', 'config:read'],
        expires_in_days: 30,
      },
    });
    assert(createdKey.response.status === 201, `API key creation failed: ${JSON.stringify(createdKey.body)}`);
    assert(/^tpk_live_[a-f0-9]{8}_[a-f0-9]{64}$/.test(createdKey.body.api_key), 'API key format is invalid.');
    assert(createdKey.body.key_prefix.length <= 32, 'API key prefix exceeds its database column.');
    assert(createdKey.response.headers.get('ratelimit-limit') === '60', 'Starter tenant rate limit is incorrect.');

    const keyContext = await request('GET', '/api/v1/auth/api-key-context', {
      headers: { 'X-Tenant-Key': createdKey.body.api_key },
    });
    assert(keyContext.response.status === 200, 'Valid API key was rejected.');
    assert(keyContext.body.tenant_id === tenantId, 'API key resolved the wrong tenant.');

    const listedKeys = await request('GET', '/api/v1/auth/api-keys', {
      headers: { Authorization: `Bearer ${registration.body.access_token}` },
    });
    assert(listedKeys.response.status === 200 && listedKeys.body.api_keys.length === 1, 'API key listing failed.');
    assert(!('key_hash' in listedKeys.body.api_keys[0]), 'API key hash was exposed.');

    const limitedKey = await request('POST', '/api/v1/auth/api-keys', {
      headers: { Authorization: `Bearer ${registration.body.access_token}` },
      body: {
        name: 'Limited Permission Key',
        permissions: ['chat:write'],
        expires_in_days: 30,
      },
    });
    assert(limitedKey.response.status === 201, 'Limited API key creation failed.');
    const limitedContext = await request('GET', '/api/v1/auth/api-key-context', {
      headers: { 'X-Tenant-Key': limitedKey.body.api_key },
    });
    assert(limitedContext.response.status === 403, 'API-key permission enforcement failed.');
    await request('DELETE', `/api/v1/auth/api-keys/${limitedKey.body.id}`, {
      headers: { Authorization: `Bearer ${registration.body.access_token}` },
    });

    const revokedKey = await request('DELETE', `/api/v1/auth/api-keys/${createdKey.body.id}`, {
      headers: { Authorization: `Bearer ${registration.body.access_token}` },
    });
    assert(revokedKey.response.status === 204, 'API key revocation failed.');

    const revokedContext = await request('GET', '/api/v1/auth/api-key-context', {
      headers: { 'X-Tenant-Key': createdKey.body.api_key },
    });
    assert(revokedContext.response.status === 401, 'Revoked API key was accepted.');

    await adminSql`UPDATE tenants SET plan_tier = 'pro' WHERE id = ${tenantId}`;
    const proLogin = await request('POST', '/api/v1/auth/login', {
      body: { email: adminEmail, password },
    });
    assert(proLogin.response.status === 200, 'Pro-plan login failed.');
    const proLimitedRoute = await request('GET', '/api/v1/auth/api-keys', {
      headers: { Authorization: `Bearer ${proLogin.body.access_token}` },
    });
    assert(proLimitedRoute.response.headers.get('ratelimit-limit') === '300', 'Pro tenant rate limit is incorrect.');

    const rotated = await request('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: registration.body.refresh_token },
    });
    assert(rotated.response.status === 200, 'Refresh-token rotation failed.');
    assert(rotated.body.refresh_token !== registration.body.refresh_token, 'Refresh token was not rotated.');

    const reuse = await request('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: registration.body.refresh_token },
    });
    assert(reuse.response.status === 401, 'Reused refresh token was accepted.');

    const familyRevoked = await request('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: rotated.body.refresh_token },
    });
    assert(familyRevoked.response.status === 401, 'Refresh-token family was not revoked after reuse.');

    const relogin = await request('POST', '/api/v1/auth/login', {
      body: { email: adminEmail, password },
    });
    assert(relogin.response.status === 200, 'Admin re-login failed.');

    const logout = await request('POST', '/api/v1/auth/logout', {
      body: { refresh_token: relogin.body.refresh_token },
    });
    assert(logout.response.status === 204, 'Logout failed.');

    const afterLogout = await request('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: relogin.body.refresh_token },
    });
    assert(afterLogout.response.status === 401, 'Logged-out refresh token was accepted.');

    const logoutAllLogin = await request('POST', '/api/v1/auth/login', {
      body: { email: adminEmail, password },
    });
    const logoutAll = await request('POST', '/api/v1/auth/logout-all', {
      headers: { Authorization: `Bearer ${logoutAllLogin.body.access_token}` },
    });
    assert(logoutAll.response.status === 204, 'Logout-all failed.');
    const afterLogoutAll = await request('POST', '/api/v1/auth/refresh', {
      body: { refresh_token: logoutAllLogin.body.refresh_token },
    });
    assert(afterLogoutAll.response.status === 401, 'Logout-all did not revoke the refresh token.');

    const originalGoogleVerifier = OAuth2Client.prototype.verifyIdToken;
    await adminSql`UPDATE users SET is_active = FALSE WHERE tenant_id = ${tenantId} AND email = ${adminEmail}`;
    OAuth2Client.prototype.verifyIdToken = async () => ({
      getPayload: () => ({ email: adminEmail, name: 'Disabled User', email_verified: true }),
    });
    try {
      const disabledGoogle = await request('POST', '/api/v1/auth/google', {
        body: { id_token: 'verified-test-token' },
      });
      assert(disabledGoogle.response.status === 401, 'Deactivated user logged in through Google.');
    } finally {
      OAuth2Client.prototype.verifyIdToken = originalGoogleVerifier;
      await adminSql`UPDATE users SET is_active = TRUE WHERE tenant_id = ${tenantId} AND email = ${adminEmail}`;
    }

    const forgedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const forgedPayload = Buffer.from(JSON.stringify({ email: adminEmail })).toString('base64url');
    const forgedGoogle = await request('POST', '/api/v1/auth/google', {
      body: { id_token: `${forgedHeader}.${forgedPayload}.` },
    });
    assert(forgedGoogle.response.status === 401, 'Forged Google token was accepted.');

    const blockedCors = await request('GET', '/health', {
      headers: { Origin: 'https://malicious.example' },
    });
    assert(blockedCors.response.status === 403, 'Disallowed CORS origin was accepted.');

    await clearRateLimits(redis);
    let rateLimited = false;
    for (let attempt = 1; attempt <= 21; attempt += 1) {
      const response = await request('POST', '/api/v1/auth/login', {
        body: { email: `missing-${suffix}@example.test`, password },
      });
      if (attempt <= 20) {
        assert(response.response.status === 401, `Authentication attempt ${attempt} was limited too early.`);
      } else {
        rateLimited = response.response.status === 429 && response.response.headers.has('retry-after');
      }
    }
    assert(rateLimited, 'Public authentication rate limit did not activate on attempt 21.');

    console.log('Module 2 authentication and security verification passed.');
  } finally {
    if (tenantId) await adminSql.begin(async (sql) => {
      await sql`SELECT set_config('app.security_record_maintenance', 'on', true)`;
      await sql`DELETE FROM tenants WHERE id = ${tenantId}`;
    });
    await clearRateLimits(redis).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([
      adminSql.end(),
      redis.quit().catch(() => redis.disconnect()),
      closeDbClient(),
      closeRateLimiterRedis(),
    ]);
  }
}

verifyModule2().catch((error) => {
  console.error('Module 2 verification failed:', error.message);
  process.exit(1);
});
