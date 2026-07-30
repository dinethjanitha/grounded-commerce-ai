const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const postgres = require('postgres');
const Redis = require('ioredis');
const bcrypt = require('bcryptjs');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
const { app } = require('../dist/app.js');
const { generateTotpCode } = require('../dist/security/totp.js');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
const { closeDbClient } = require('@ai-saas/shared');

function assert(condition, message) { if (!condition) throw new Error(message); }
async function body(response) { if (response.status === 204) return null; const value = await response.text(); return value ? JSON.parse(value) : null; }
async function clearRateLimits(redis) {
  let cursor = '0';
  do { const result = await redis.scan(cursor, 'MATCH', 'ratelimit:*', 'COUNT', 100); cursor = result[0]; if (result[1].length) await redis.del(...result[1]); } while (cursor !== '0');
}

async function verify() {
  for (const name of ['MIGRATION_DATABASE_URL', 'DATABASE_URL', 'REDIS_URL']) if (!process.env[name]) throw new Error(`${name} is required.`);
  const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const appSql = postgres(process.env.DATABASE_URL, { max: 1 });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  const suffix = crypto.randomBytes(6).toString('hex');
  const password = 'Module-2.5-password-123';
  const platformPassword = 'Platform-password-12345';
  const mfaSecret = 'JBSWY3DPEHPK3PXP';
  const ownerEmail = `owner-${suffix}@example.test`;
  const memberEmail = `member-${suffix}@example.test`;
  const platformEmail = `platform-${suffix}@example.test`;
  const tenantIds = [];
  let platformAdminId;
  let server;

  try {
    const applied = await adminSql`SELECT name FROM schema_migrations WHERE name IN ('0003_tenant_control_plane.sql', '0004_platform_session_hardening.sql', '0006_tenant_lifecycle_guards.sql')`;
    assert(applied.length === 3, 'Module 2.5 migrations are not fully applied.');
    const platformHash = await bcrypt.hash(platformPassword, 12);
    const platformRows = await adminSql`
      INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret)
      VALUES (${platformEmail}, ${platformHash}, 'Module 2.5 Superadmin', 'superadmin', ${mfaSecret}) RETURNING id
    `;
    platformAdminId = platformRows[0].id;
    await clearRateLimits(redis);
    server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const request = async (method, route, options = {}) => {
      const headers = { ...(options.headers || {}) };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${baseUrl}${route}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
      return { response, body: await body(response) };
    };

    const registration = await request('POST', '/api/v1/auth/register', { body: {
      company_name: 'Module 2.5 Company', domain: `module25-${suffix}.test`, vertical: 'services',
      full_name: 'Company Owner', email: ownerEmail, password,
    } });
    assert(registration.response.status === 201, `Registration failed: ${JSON.stringify(registration.body)}`);
    const tenantId = registration.body.tenant.id;
    tenantIds.push(tenantId);
    let ownerAccess = registration.body.access_token;
    assert(registration.body.user.role === 'owner', 'First company user was not created as owner.');

    const company = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${ownerAccess}`, 'X-Request-ID': `verify-${suffix}` } });
    assert(company.response.status === 200 && company.body.tenant.status === 'active', 'Company profile lookup failed.');
    assert(company.response.headers.has('x-request-id'), 'Request ID was not returned.');
    const update = await request('PATCH', '/api/v1/tenant', { headers: { Authorization: `Bearer ${ownerAccess}` }, body: { name: 'Updated Module 2.5 Company', settings: { timezone: 'Asia/Colombo' } } });
    assert(update.response.status === 200 && update.body.tenant.settings.timezone === 'Asia/Colombo', 'Company update failed.');

    const entitlements = await request('GET', '/api/v1/tenant/entitlements', { headers: { Authorization: `Bearer ${ownerAccess}` } });
    assert(entitlements.response.status === 200 && Number(entitlements.body.entitlements.max_users) === 5, 'Starter entitlements are incorrect.');

    const invitation = await request('POST', '/api/v1/tenant/invitations', { headers: { Authorization: `Bearer ${ownerAccess}` }, body: { email: memberEmail, role: 'agent', expires_in_hours: 24 } });
    assert(invitation.response.status === 201 && invitation.body.invitation.invitation_token, `Invitation failed: ${JSON.stringify(invitation.body)}`);
    const accepted = await request('POST', '/api/v1/tenant/invitations/accept', { body: { token: invitation.body.invitation.invitation_token, full_name: 'Invited Agent', password } });
    assert(accepted.response.status === 201 && accepted.body.user.role === 'agent', 'Invitation acceptance failed.');
    const reused = await request('POST', '/api/v1/tenant/invitations/accept', { body: { token: invitation.body.invitation.invitation_token, full_name: 'Reuse', password } });
    assert(reused.response.status === 400, 'Invitation token was reusable.');
    const noContextInvitations = await appSql`SELECT id FROM tenant_invitations`;
    const noContextAudits = await appSql`SELECT id FROM audit_logs`;
    assert(noContextInvitations.length === 0 && noContextAudits.length === 0, 'New tenant tables exposed rows without an RLS context.');
    const visibleInvitationCount = await appSql.begin(async (sql) => {
      await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
      const rows = await sql`SELECT COUNT(*) AS count FROM tenant_invitations`;
      return Number(rows[0].count);
    });
    assert(visibleInvitationCount >= 1, 'Tenant invitation was not visible inside its tenant RLS context.');
    const foreignInvitationCount = await appSql.begin(async (sql) => {
      await sql`SELECT set_config('app.current_tenant_id', ${crypto.randomUUID()}, true)`;
      const rows = await sql`SELECT COUNT(*) AS count FROM tenant_invitations`;
      return Number(rows[0].count);
    });
    assert(foreignInvitationCount === 0, 'Invitation data crossed tenant RLS boundaries.');

    const memberLogin = await request('POST', '/api/v1/auth/login', { body: { email: memberEmail, password } });
    assert(memberLogin.response.status === 200, 'Invited member login failed.');
    const agentForbidden = await request('GET', '/api/v1/tenant/members', { headers: { Authorization: `Bearer ${memberLogin.body.access_token}` } });
    assert(agentForbidden.response.status === 403, 'Agent accessed company member management.');
    const members = await request('GET', '/api/v1/tenant/members?search=member&page=1&limit=10', { headers: { Authorization: `Bearer ${ownerAccess}` } });
    assert(members.response.status === 200 && members.body.total === 1, 'Member search or pagination failed.');
    const memberId = accepted.body.user.id;
    const invalidOwnerPromotion = await request('PATCH', `/api/v1/tenant/members/${memberId}`, { headers: { Authorization: `Bearer ${ownerAccess}` }, body: { role: 'owner' } });
    assert(invalidOwnerPromotion.response.status === 400, 'Generic member update bypassed the atomic ownership-transfer workflow.');
    const deactivate = await request('DELETE', `/api/v1/tenant/members/${memberId}`, { headers: { Authorization: `Bearer ${ownerAccess}` } });
    assert(deactivate.response.status === 204, 'Member deactivation failed.');
    const staleMember = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${memberLogin.body.access_token}` } });
    assert(staleMember.response.status === 403 || staleMember.response.status === 401, 'Deactivated member access token remained usable.');

    const platformLogin = await request('POST', '/api/v1/platform/auth/login', { body: { email: platformEmail, password: platformPassword } });
    assert(platformLogin.response.status === 200 && platformLogin.body.mfa_required, 'Platform login did not require MFA.');
    const wrongMfa = await request('POST', '/api/v1/platform/auth/verify-mfa', { body: { challenge_token: platformLogin.body.challenge_token, code: '000000' } });
    assert(wrongMfa.response.status === 401, 'Invalid platform MFA code was accepted.');
    const mfa = await request('POST', '/api/v1/platform/auth/verify-mfa', { body: { challenge_token: platformLogin.body.challenge_token, code: generateTotpCode(mfaSecret) } });
    assert(mfa.response.status === 200 && mfa.body.access_token, 'Platform MFA verification failed.');
    const reusedMfa = await request('POST', '/api/v1/platform/auth/verify-mfa', { body: { challenge_token: platformLogin.body.challenge_token, code: generateTotpCode(mfaSecret) } });
    assert(reusedMfa.response.status === 401, 'Platform MFA challenge was reusable.');
    const platformAccess = mfa.body.access_token;
    const tenantList = await request('GET', `/api/v1/platform/tenants?search=${suffix}`, { headers: { Authorization: `Bearer ${platformAccess}` } });
    assert(tenantList.response.status === 200 && tenantList.body.total === 1, 'Platform tenant search failed.');

    const planChange = await request('POST', `/api/v1/platform/tenants/${tenantId}/plan`, { headers: { Authorization: `Bearer ${platformAccess}` }, body: { plan_tier: 'pro', reason: 'Acceptance test plan upgrade' } });
    assert(planChange.response.status === 200 && planChange.body.tenant.plan_tier === 'pro', 'Platform plan change failed.');
    const staleOwner = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${ownerAccess}` } });
    assert(staleOwner.response.status === 401, 'Tenant authorization version did not invalidate old access token.');
    const ownerRelogin = await request('POST', '/api/v1/auth/login', { body: { email: ownerEmail, password } });
    assert(ownerRelogin.response.status === 200, 'Owner could not login after plan change.');
    ownerAccess = ownerRelogin.body.access_token;
    const proEntitlements = await request('GET', '/api/v1/tenant/entitlements', { headers: { Authorization: `Bearer ${ownerAccess}` } });
    assert(Number(proEntitlements.body.entitlements.requests_per_minute) === 300, 'Plan entitlements did not update.');

    const apiKey = await request('POST', '/api/v1/auth/api-keys', { headers: { Authorization: `Bearer ${ownerAccess}` }, body: { name: 'Suspension Test Key' } });
    assert(apiKey.response.status === 201, 'API key setup for suspension test failed.');
    const suspend = await request('POST', `/api/v1/platform/tenants/${tenantId}/status`, { headers: { Authorization: `Bearer ${platformAccess}` }, body: { status: 'suspended', reason: 'Acceptance test suspension' } });
    assert(suspend.response.status === 200 && suspend.body.tenant.status === 'suspended', 'Tenant suspension failed.');
    const blockedToken = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${ownerAccess}` } });
    assert(blockedToken.response.status === 403, 'Suspended tenant access token was accepted.');
    const blockedKey = await request('GET', '/api/v1/auth/api-key-context', { headers: { 'X-Tenant-Key': apiKey.body.api_key } });
    assert(blockedKey.response.status === 401, 'Suspended tenant API key was accepted.');
    const blockedLogin = await request('POST', '/api/v1/auth/login', { body: { email: ownerEmail, password } });
    assert(blockedLogin.response.status === 401, 'Suspended tenant login was accepted.');

    const reactivate = await request('POST', `/api/v1/platform/tenants/${tenantId}/status`, { headers: { Authorization: `Bearer ${platformAccess}` }, body: { status: 'active', reason: 'Acceptance test reactivation' } });
    assert(reactivate.response.status === 200, 'Tenant reactivation failed.');
    const recovered = await request('POST', '/api/v1/auth/login', { body: { email: ownerEmail, password } });
    assert(recovered.response.status === 200, 'Reactivated tenant could not login.');

    const reactivateMember = await request('PATCH', `/api/v1/tenant/members/${memberId}`, { headers: { Authorization: `Bearer ${recovered.body.access_token}` }, body: { is_active: true } });
    assert(reactivateMember.response.status === 200, 'Member could not be reactivated for ownership transfer.');
    const ownership = await request('POST', `/api/v1/tenant/members/${memberId}/transfer-ownership`, { headers: { Authorization: `Bearer ${recovered.body.access_token}` } });
    assert(ownership.response.status === 200 && ownership.body.ownership.new_owner.role === 'owner', 'Atomic ownership transfer failed.');
    const invalidatedPreviousOwner = await request('GET', '/api/v1/tenant', { headers: { Authorization: `Bearer ${recovered.body.access_token}` } });
    assert(invalidatedPreviousOwner.response.status === 401, 'Ownership transfer did not invalidate the previous owner session.');
    const newOwnerLogin = await request('POST', '/api/v1/auth/login', { body: { email: memberEmail, password } });
    assert(newOwnerLogin.response.status === 200 && newOwnerLogin.body.user.role === 'owner', 'New owner could not authenticate with the owner role.');

    const closeTenant = await request('POST', `/api/v1/platform/tenants/${tenantId}/status`, { headers: { Authorization: `Bearer ${platformAccess}` }, body: { status: 'closed', reason: 'Acceptance test terminal closure' } });
    assert(closeTenant.response.status === 200 && closeTenant.body.tenant.status === 'closed', 'Tenant terminal closure failed.');
    const reopenClosed = await request('POST', `/api/v1/platform/tenants/${tenantId}/status`, { headers: { Authorization: `Bearer ${platformAccess}` }, body: { status: 'active', reason: 'Forbidden tenant reopen' } });
    assert(reopenClosed.response.status === 400, 'A closed tenant was reactivated.');
    const replanClosed = await request('POST', `/api/v1/platform/tenants/${tenantId}/plan`, { headers: { Authorization: `Bearer ${platformAccess}` }, body: { plan_tier: 'starter', reason: 'Forbidden closed-tenant plan change' } });
    assert(replanClosed.response.status === 400, 'A closed tenant plan was changed.');

    const audits = await request('GET', `/api/v1/platform/audit-logs?tenant_id=${tenantId}&limit=100`, { headers: { Authorization: `Bearer ${platformAccess}` } });
    assert(audits.response.status === 200 && audits.body.audit_logs.some((entry) => entry.action === 'tenant.suspended'), 'Platform audit log is missing suspension action.');
    assert(audits.body.audit_logs.some((entry) => entry.action === 'tenant.closed'), 'Platform audit log is missing terminal closure action.');
    assert(audits.body.audit_logs.some((entry) => entry.action === 'member.updated'), 'Tenant audit log is missing member action.');
    assert(audits.body.audit_logs.some((entry) => entry.action === 'ownership.transferred'), 'Tenant audit log is missing ownership transfer.');

    const refreshedPlatform = await request('POST', '/api/v1/platform/auth/refresh', { body: { refresh_token: mfa.body.refresh_token } });
    assert(refreshedPlatform.response.status === 200, 'Platform refresh rotation failed.');
    const reusedPlatformRefresh = await request('POST', '/api/v1/platform/auth/refresh', { body: { refresh_token: mfa.body.refresh_token } });
    assert(reusedPlatformRefresh.response.status === 401, 'Reused platform refresh token was accepted.');
    const revokedPlatformFamily = await request('POST', '/api/v1/platform/auth/refresh', { body: { refresh_token: refreshedPlatform.body.refresh_token } });
    assert(revokedPlatformFamily.response.status === 401, 'Platform session family was not revoked after refresh-token reuse.');
    const secondPlatformLogin = await request('POST', '/api/v1/platform/auth/login', { body: { email: platformEmail, password: platformPassword } });
    const secondMfa = await request('POST', '/api/v1/platform/auth/verify-mfa', { body: { challenge_token: secondPlatformLogin.body.challenge_token, code: generateTotpCode(mfaSecret) } });
    assert(secondMfa.response.status === 200, 'Platform administrator could not create a clean session after reuse handling.');
    const platformLogout = await request('POST', '/api/v1/platform/auth/logout', { body: { refresh_token: secondMfa.body.refresh_token } });
    assert(platformLogout.response.status === 204, 'Platform logout failed.');

    console.log('Module 2.5 tenant control-plane verification passed.');
  } finally {
    if (tenantIds.length || platformAdminId) {
      await adminSql.begin(async (sql) => {
        await sql`SELECT set_config('app.security_record_maintenance', 'on', true)`;
        await sql`DELETE FROM audit_logs WHERE tenant_id = ANY(${tenantIds}) OR actor_id = ${platformAdminId || null}`;
        for (const tenantId of tenantIds) await sql`DELETE FROM tenants WHERE id = ${tenantId}`;
      }).catch(() => undefined);
      if (platformAdminId) await adminSql`
        UPDATE platform_admins SET is_active = FALSE, auth_version = auth_version + 1
        WHERE id = ${platformAdminId}
      `.catch(() => undefined);
    }
    await clearRateLimits(redis).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([adminSql.end(), appSql.end(), redis.quit().catch(() => redis.disconnect()), closeDbClient(), closeRateLimiterRedis()]);
  }
}

verify().catch((error) => { console.error('Module 2.5 verification failed:', error.message); process.exit(1); });
