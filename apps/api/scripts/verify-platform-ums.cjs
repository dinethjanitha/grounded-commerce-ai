const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const postgres = require('postgres');
const Redis = require('ioredis');
const bcrypt = require('bcryptjs');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.RESEND_API_KEY = '';

const { app } = require('../dist/app.js');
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
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  const suffix = crypto.randomBytes(6).toString('hex');
  const rootEmail = 'platform-ums-root@local.test';
  const adminEmail = `platform-admin-${suffix}@example.test`;
  const supportEmail = `platform-support-${suffix}@example.test`;
  const revokedEmail = `platform-revoked-${suffix}@example.test`;
  const tenantOwnerEmail = `platform-tenant-owner-${suffix}@example.test`;
  const rootPassword = `Platform-Root-${suffix}-Password-123`;
  const staffPassword = 'Platform-Staff-Password-12345';
  const tenantPassword = 'Tenant-Owner-Password-12345';
  const rootSecret = 'JBSWY3DPEHPK3PXP';
  const platformIds = [];
  const invitationIds = [];
  let rootId;
  let tenantId;
  let server;

  try {
    const applied = await adminSql`SELECT 1 FROM schema_migrations WHERE name = '0007_platform_administrator_ums.sql'`;
    assert(applied.length === 1, 'Platform administrator UMS migration is not applied.');
    const rootHash = await bcrypt.hash(rootPassword, 12);
    const roots = await adminSql`
      INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret, is_active, mfa_reset_required)
      VALUES (${rootEmail}, ${rootHash}, 'Platform UMS Verification Root', 'superadmin', ${rootSecret}, TRUE, FALSE)
      ON CONFLICT (LOWER(email)) DO UPDATE SET password_hash = EXCLUDED.password_hash,
        role = 'superadmin', mfa_secret = EXCLUDED.mfa_secret, is_active = TRUE,
        mfa_reset_required = FALSE, auth_version = platform_admins.auth_version + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING id
    `;
    rootId = roots[0].id;
    await adminSql`UPDATE platform_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE platform_admin_id = ${rootId}`;
    await clearRateLimits(redis);
    server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const request = async (method, route, options = {}) => {
      const headers = { ...(options.headers || {}) };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${baseUrl}${route}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
      return { response, body: await responseBody(response) };
    };
    const authenticate = async (email, password, secret) => {
      await clearRateLimits(redis);
      const login = await request('POST', '/api/v1/platform/auth/login', { body: { email, password } });
      assert(login.response.status === 200 && login.body.challenge_token, `Platform login failed for ${email}: ${JSON.stringify(login.body)}`);
      const mfa = await request('POST', '/api/v1/platform/auth/verify-mfa', { body: { challenge_token: login.body.challenge_token, code: generateTotpCode(secret) } });
      assert(mfa.response.status === 200 && mfa.body.access_token, `Platform MFA failed for ${email}: ${JSON.stringify(mfa.body)}`);
      return mfa.body;
    };

    const rootTokens = await authenticate(rootEmail, rootPassword, rootSecret);
    const rootHeaders = { Authorization: `Bearer ${rootTokens.access_token}`, 'X-Request-ID': `platform-ums-${suffix}` };
    const registration = await request('POST', '/api/v1/auth/register', { body: {
      company_name: 'Platform UMS Tenant', domain: `platform-ums-${suffix}.test`, vertical: 'services',
      full_name: 'Tenant Owner', email: tenantOwnerEmail, password: tenantPassword,
    } });
    assert(registration.response.status === 201, `Tenant fixture registration failed: ${JSON.stringify(registration.body)}`);
    tenantId = registration.body.tenant.id;

    const adminInvite = await request('POST', '/api/v1/platform/administrators/invitations', { headers: rootHeaders, body: {
      email: adminEmail, full_name: 'Operations Administrator', role: 'admin', expires_in_hours: 24,
    } });
    assert(adminInvite.response.status === 201 && adminInvite.body.invitation.activation_token, `Admin invitation failed: ${JSON.stringify(adminInvite.body)}`);
    invitationIds.push(adminInvite.body.invitation.id);
    const adminToken = adminInvite.body.invitation.activation_token;
    const adminPreview = await request('GET', `/api/v1/platform/auth/invitations?token=${encodeURIComponent(adminToken)}`);
    assert(adminPreview.response.status === 200 && adminPreview.body.invitation.role === 'admin', 'Admin invitation preview failed.');
    const adminSecret = adminPreview.body.invitation.mfa_secret;
    const adminActivation = await request('POST', '/api/v1/platform/auth/invitations/accept', { body: {
      token: adminToken, password: staffPassword, code: generateTotpCode(adminSecret),
    } });
    assert(adminActivation.response.status === 201 && adminActivation.body.admin.role === 'admin', `Admin activation failed: ${JSON.stringify(adminActivation.body)}`);
    const adminId = adminActivation.body.admin.id;
    platformIds.push(adminId);
    const reusedActivation = await request('POST', '/api/v1/platform/auth/invitations/accept', { body: {
      token: adminToken, password: staffPassword, code: generateTotpCode(adminSecret),
    } });
    assert(reusedActivation.response.status === 400, 'Platform activation token was reusable.');

    const adminTokens = await authenticate(adminEmail, staffPassword, adminSecret);
    const adminHeaders = { Authorization: `Bearer ${adminTokens.access_token}` };
    const adminTenantRead = await request('GET', `/api/v1/platform/tenants/${tenantId}`, { headers: adminHeaders });
    assert(adminTenantRead.response.status === 200, 'Admin could not inspect a tenant.');
    const adminPlan = await request('POST', `/api/v1/platform/tenants/${tenantId}/plan`, { headers: adminHeaders, body: { plan_tier: 'pro', reason: 'Platform UMS admin authorization test' } });
    assert(adminPlan.response.status === 200 && adminPlan.body.tenant.plan_tier === 'pro', 'Admin could not perform tenant operations.');
    const adminStaffDenied = await request('GET', '/api/v1/platform/administrators', { headers: adminHeaders });
    assert(adminStaffDenied.response.status === 403, 'Admin accessed platform staff management.');

    const supportInvite = await request('POST', '/api/v1/platform/administrators/invitations', { headers: rootHeaders, body: {
      email: supportEmail, full_name: 'Support Specialist', role: 'support', expires_in_hours: 24,
    } });
    assert(supportInvite.response.status === 201 && supportInvite.body.invitation.activation_token, 'Support invitation failed.');
    invitationIds.push(supportInvite.body.invitation.id);
    const firstSupportToken = supportInvite.body.invitation.activation_token;
    const supportResend = await request('POST', `/api/v1/platform/administrators/invitations/${supportInvite.body.invitation.id}/resend`, { headers: rootHeaders });
    assert(supportResend.response.status === 200 && supportResend.body.invitation.activation_token, 'Support invitation resend failed.');
    const oldSupportPreview = await request('GET', `/api/v1/platform/auth/invitations?token=${encodeURIComponent(firstSupportToken)}`);
    assert(oldSupportPreview.response.status === 400, 'Resent invitation did not invalidate its prior token.');
    const supportToken = supportResend.body.invitation.activation_token;
    const supportPreview = await request('GET', `/api/v1/platform/auth/invitations?token=${encodeURIComponent(supportToken)}`);
    const supportSecret = supportPreview.body.invitation.mfa_secret;
    const supportActivation = await request('POST', '/api/v1/platform/auth/invitations/accept', { body: {
      token: supportToken, password: staffPassword, code: generateTotpCode(supportSecret),
    } });
    assert(supportActivation.response.status === 201 && supportActivation.body.admin.role === 'support', 'Support activation failed.');
    const supportId = supportActivation.body.admin.id;
    platformIds.push(supportId);
    const supportTokens = await authenticate(supportEmail, staffPassword, supportSecret);
    const supportHeaders = { Authorization: `Bearer ${supportTokens.access_token}` };
    const supportTenantRead = await request('GET', `/api/v1/platform/tenants/${tenantId}`, { headers: supportHeaders });
    assert(supportTenantRead.response.status === 200, 'Support could not inspect a tenant.');
    const supportMutation = await request('POST', `/api/v1/platform/tenants/${tenantId}/plan`, { headers: supportHeaders, body: { plan_tier: 'starter', reason: 'This must be forbidden' } });
    assert(supportMutation.response.status === 403, 'Support changed a tenant plan.');
    const supportGlobalAudit = await request('GET', '/api/v1/platform/audit-logs', { headers: supportHeaders });
    assert(supportGlobalAudit.response.status === 403, 'Support accessed unfiltered platform audit logs.');
    const supportTenantAudit = await request('GET', `/api/v1/platform/audit-logs?tenant_id=${tenantId}`, { headers: supportHeaders });
    assert(supportTenantAudit.response.status === 200, 'Support could not inspect tenant-scoped audit logs.');

    const revokedInvite = await request('POST', '/api/v1/platform/administrators/invitations', { headers: rootHeaders, body: {
      email: revokedEmail, full_name: 'Revoked Invitation', role: 'support', expires_in_hours: 24,
    } });
    invitationIds.push(revokedInvite.body.invitation.id);
    const revokedToken = revokedInvite.body.invitation.activation_token;
    const revoke = await request('POST', `/api/v1/platform/administrators/invitations/${revokedInvite.body.invitation.id}/revoke`, { headers: rootHeaders, body: { reason: 'Invitation no longer required' } });
    assert(revoke.response.status === 200 && revoke.body.invitation.status === 'revoked', 'Invitation revocation failed.');
    const revokedPreview = await request('GET', `/api/v1/platform/auth/invitations?token=${encodeURIComponent(revokedToken)}`);
    assert(revokedPreview.response.status === 400, 'Revoked platform invitation remained usable.');

    const selfDeactivate = await request('PATCH', `/api/v1/platform/administrators/${rootId}`, { headers: rootHeaders, body: { is_active: false, reason: 'Self-deactivation must fail' } });
    assert(selfDeactivate.response.status === 400, 'Superadmin self-deactivation was accepted.');
    const selfDemote = await request('PATCH', `/api/v1/platform/administrators/${rootId}`, { headers: rootHeaders, body: { role: 'admin', reason: 'Self-demotion must fail' } });
    assert(selfDemote.response.status === 400, 'Superadmin self-demotion was accepted.');

    const mfaReset = await request('POST', `/api/v1/platform/administrators/${adminId}/mfa-reset`, { headers: rootHeaders, body: { reason: 'Authenticator replacement acceptance test' } });
    assert(mfaReset.response.status === 200 && mfaReset.body.recovery_token, 'Protected MFA reset request failed.');
    const invalidatedAdminAccess = await request('GET', '/api/v1/platform/tenants', { headers: adminHeaders });
    assert(invalidatedAdminAccess.response.status === 401, 'MFA reset did not immediately invalidate the admin session.');
    const blockedAdminLogin = await request('POST', '/api/v1/platform/auth/login', { body: { email: adminEmail, password: staffPassword } });
    assert(blockedAdminLogin.response.status === 401, 'Admin signed in before completing MFA recovery.');
    const recoveryToken = mfaReset.body.recovery_token;
    const recoveryPreview = await request('GET', `/api/v1/platform/auth/mfa-reset?token=${encodeURIComponent(recoveryToken)}`);
    assert(recoveryPreview.response.status === 200, 'MFA recovery preview failed.');
    const replacementSecret = recoveryPreview.body.recovery.mfa_secret;
    const recoveryComplete = await request('POST', '/api/v1/platform/auth/mfa-reset', { body: { token: recoveryToken, code: generateTotpCode(replacementSecret) } });
    assert(recoveryComplete.response.status === 200 && !recoveryComplete.body.admin.mfa_reset_required, 'MFA recovery completion failed.');
    const reusedRecovery = await request('POST', '/api/v1/platform/auth/mfa-reset', { body: { token: recoveryToken, code: generateTotpCode(replacementSecret) } });
    assert(reusedRecovery.response.status === 400, 'MFA recovery token was reusable.');
    const recoveredAdminTokens = await authenticate(adminEmail, staffPassword, replacementSecret);
    const recoveredAdminHeaders = { Authorization: `Bearer ${recoveredAdminTokens.access_token}` };
    const recoveredStaffDenied = await request('GET', '/api/v1/platform/administrators', { headers: recoveredAdminHeaders });
    assert(recoveredStaffDenied.response.status === 403, 'Recovered admin accessed platform staff management.');

    const deactivateAdmin = await request('PATCH', `/api/v1/platform/administrators/${adminId}`, { headers: rootHeaders, body: { is_active: false, reason: 'Account status acceptance test' } });
    assert(deactivateAdmin.response.status === 200 && !deactivateAdmin.body.admin.is_active, 'Admin deactivation failed.');
    const invalidatedRecoveredAccess = await request('GET', '/api/v1/platform/tenants', { headers: recoveredAdminHeaders });
    assert(invalidatedRecoveredAccess.response.status === 401, 'Admin deactivation did not invalidate active sessions.');
    const reactivateAdmin = await request('PATCH', `/api/v1/platform/administrators/${adminId}`, { headers: rootHeaders, body: { is_active: true, reason: 'Account reactivation acceptance test' } });
    assert(reactivateAdmin.response.status === 200 && reactivateAdmin.body.admin.is_active, 'Admin reactivation failed.');

    let finalSuperadminBlocked = false;
    try {
      await adminSql.begin(async (tx) => {
        await tx`UPDATE platform_admins SET is_active = FALSE WHERE role = 'superadmin' AND id <> ${rootId}`;
        await tx`UPDATE platform_admins SET is_active = FALSE WHERE id = ${rootId}`;
      });
    } catch (error) { finalSuperadminBlocked = /final active superadmin/i.test(error.message); }
    assert(finalSuperadminBlocked, 'Database allowed removal of the final active superadmin.');

    let hardDeleteBlocked = false;
    try { await adminSql`DELETE FROM platform_admins WHERE id = ${supportId}`; } catch (error) { hardDeleteBlocked = /cannot be hard-deleted/i.test(error.message); }
    assert(hardDeleteBlocked, 'Database allowed hard deletion of a platform administrator.');

    const audits = await request('GET', '/api/v1/platform/audit-logs?limit=100', { headers: rootHeaders });
    assert(audits.response.status === 200, 'Superadmin global audit lookup failed.');
    for (const action of ['platform_admin.invited', 'platform_admin.invitation_accepted', 'platform_admin.updated', 'platform_admin.mfa_reset_requested', 'platform_admin.mfa_reset_completed']) {
      assert(audits.body.audit_logs.some((entry) => entry.action === action), `Platform audit log is missing ${action}.`);
    }
    const filteredAudits = await request('GET', `/api/v1/platform/audit-logs?actor_type=platform_admin&action=mfa_reset&search=${encodeURIComponent('Authenticator replacement')}`, { headers: rootHeaders });
    assert(filteredAudits.response.status === 200 && filteredAudits.body.total >= 1, 'Platform audit server-side filters returned no matching event.');
    assert(filteredAudits.body.audit_logs.every((entry) => entry.actor_type === 'platform_admin' && entry.action.includes('mfa_reset')), 'Platform audit filters returned an unrelated event.');

    console.log('Platform administrator UMS verification passed.');
  } finally {
    if (tenantId) await adminSql.begin(async (sql) => {
      await sql`SELECT set_config('app.security_record_maintenance', 'on', true)`;
      await sql`DELETE FROM tenants WHERE id = ${tenantId}`;
    }).catch(() => undefined);
    if (platformIds.length) await adminSql`UPDATE platform_admins SET is_active = FALSE, auth_version = auth_version + 1 WHERE id = ANY(${platformIds})`.catch(() => undefined);
    if (rootId) await adminSql`UPDATE platform_admins SET is_active = FALSE, auth_version = auth_version + 1 WHERE id = ${rootId}`.catch(() => undefined);
    if (platformIds.length) await adminSql`DELETE FROM platform_admin_mfa_resets WHERE platform_admin_id = ANY(${platformIds})`.catch(() => undefined);
    if (invitationIds.length) await adminSql`DELETE FROM platform_admin_invitations WHERE id = ANY(${invitationIds})`.catch(() => undefined);
    await adminSql`DELETE FROM platform_email_outbox WHERE recipient IN (${adminEmail}, ${supportEmail}, ${revokedEmail})`.catch(() => undefined);
    await clearRateLimits(redis).catch(() => undefined);
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([adminSql.end(), redis.quit().catch(() => redis.disconnect()), closeDbClient(), closeRateLimiterRedis()]);
  }
}

verify().catch((error) => { console.error('Platform administrator UMS verification failed:', error.message); process.exit(1); });
