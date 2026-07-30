const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');

const repositoryRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(repositoryRoot, '.env') });

const { AuthService } = require('../dist/modules/auth/auth.service.js');
const { closeDbClient } = require('@ai-saas/shared');

async function verifyAuthRlsFlow() {
  if (!process.env.MIGRATION_DATABASE_URL) {
    throw new Error('MIGRATION_DATABASE_URL is required.');
  }

  const adminSql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const suffix = Date.now().toString(36);
  const email = `rls-auth-${suffix}@example.test`;
  const domain = `rls-auth-${suffix}.test`;

  try {
    const registered = await AuthService.registerTenant({
      company_name: 'RLS Auth Verification',
      domain,
      vertical: 'services',
      full_name: 'RLS Verification User',
      email,
      password: 'temporary-test-password',
    });

    const loggedIn = await AuthService.loginUser({
      email,
      password: 'temporary-test-password',
    });

    if (loggedIn.tenant.id !== registered.tenant.id || loggedIn.user.email !== email) {
      throw new Error('Registration and login resolved different tenant identities.');
    }

    console.log('Authentication flow passed with enforced tenant RLS.');
  } finally {
    await adminSql.begin(async (sql) => {
      await sql`SELECT set_config('app.security_record_maintenance', 'on', true)`;
      await sql`DELETE FROM tenants WHERE domain = ${domain}`;
    });
    await Promise.all([adminSql.end(), closeDbClient()]);
  }
}

verifyAuthRlsFlow().catch((error) => {
  console.error('Authentication RLS verification failed:', error.message);
  process.exit(1);
});
