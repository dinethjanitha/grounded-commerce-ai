const dotenv = require('dotenv');
const postgres = require('postgres');

dotenv.config({ path: require('node:path').resolve(__dirname, '../../../.env') });

const databaseUrl = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('MIGRATION_DATABASE_URL or DATABASE_URL is required.');

const sql = postgres(databaseUrl, { max: 1 });

async function main() {
  const [tables, policies, trigger, migration, telemetryFunction, grants] = await Promise.all([
    sql.unsafe(`
      SELECT c.relname AS name, c.relforcerowsecurity AS force_rls
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname IN ('agent_runtime_runs', 'agent_runtime_steps')
      ORDER BY c.relname
    `),
    sql.unsafe(`
      SELECT tablename, policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('agent_runtime_runs', 'agent_runtime_steps')
      ORDER BY tablename, policyname
    `),
    sql.unsafe(`
      SELECT event_object_table, trigger_name
      FROM information_schema.triggers
      WHERE trigger_schema = 'public' AND trigger_name = 'agent_runtime_steps_append_only'
    `),
    sql.unsafe(`
      SELECT name
      FROM schema_migrations
      WHERE name IN (
        '0069_agent_runtime_telemetry.sql',
        '0070_agent_runtime_telemetry_retention_purge_compatibility.sql'
      )
      ORDER BY name
    `),
    sql.unsafe(`
      SELECT pg_get_functiondef('public.reject_agent_runtime_telemetry_mutation()'::regprocedure) AS definition
    `),
    sql.unsafe(`
      SELECT has_table_privilege('ai_saas_app', 'public.agent_runtime_runs', 'INSERT') AS runs_insert,
             has_table_privilege('ai_saas_app', 'public.agent_runtime_runs', 'UPDATE') AS runs_update,
             has_table_privilege('ai_saas_app', 'public.agent_runtime_steps', 'INSERT') AS steps_insert,
             has_table_privilege('ai_saas_app', 'public.agent_runtime_steps', 'UPDATE') AS steps_update
    `),
  ]);

  const tableNames = new Set(tables.map((row) => row.name));
  if (!tableNames.has('agent_runtime_runs') || !tableNames.has('agent_runtime_steps')) {
    throw new Error('Agent runtime telemetry tables are missing.');
  }
  if (tables.some((row) => row.force_rls !== true)) {
    throw new Error('Agent runtime telemetry tables must use FORCE ROW LEVEL SECURITY.');
  }
  if (policies.length !== 2) throw new Error('Tenant isolation policies are missing.');
  if (trigger.length < 2) throw new Error('Append-only telemetry trigger is missing.');
  if (migration.length !== 2) throw new Error('Migrations 0069 and 0070 are not both recorded as applied.');
  if (!telemetryFunction[0]?.definition?.includes('app.conversation_purge')) {
    throw new Error('Telemetry append-only trigger does not allow the trusted retention purge.');
  }
  if (!grants[0]?.runs_insert || !grants[0]?.runs_update || !grants[0]?.steps_insert || grants[0]?.steps_update) {
    throw new Error('Telemetry least-privilege grants are incorrect.');
  }

  console.log('Agent runtime migration live check passed: migrations 0069/0070, forced RLS, tenant policies, and retention-aware append-only trigger are active.');
}

main().catch((error) => {
  console.error(`Agent runtime migration live check failed: ${error.message}`);
  process.exitCode = 1;
}).finally(() => sql.end({ timeout: 5 }).catch(() => undefined));
