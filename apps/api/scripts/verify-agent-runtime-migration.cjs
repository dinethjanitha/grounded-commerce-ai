const fs = require('node:fs');
const path = require('node:path');
const migration = path.resolve(__dirname, '../../../packages/shared/src/db/migrations/0069_agent_runtime_telemetry.sql');
const retentionCompatibilityMigration = path.resolve(__dirname, '../../../packages/shared/src/db/migrations/0070_agent_runtime_telemetry_retention_purge_compatibility.sql');
const sql = fs.readFileSync(migration, 'utf8');
const retentionCompatibilitySql = fs.readFileSync(retentionCompatibilityMigration, 'utf8');
for (const token of ['CREATE TABLE agent_runtime_runs', 'CREATE TABLE agent_runtime_steps', 'FORCE ROW LEVEL SECURITY', 'agent_runtime_steps_append_only', 'recover_stale_agent_runtime_runs']) {
  if (!sql.includes(token)) throw new Error(`Migration missing required hardening: ${token}`);
}
if (sql.includes('GRANT ALL') || sql.includes('TO PUBLIC')) throw new Error('Migration contains broad privileges.');
for (const token of ['reject_agent_runtime_telemetry_mutation', "TG_OP = 'DELETE'", 'app.conversation_purge']) {
  if (!retentionCompatibilitySql.includes(token)) throw new Error(`Retention compatibility migration missing required hardening: ${token}`);
}
if (retentionCompatibilitySql.includes('GRANT ALL') || retentionCompatibilitySql.includes('TO PUBLIC')) {
  throw new Error('Retention compatibility migration contains broad privileges.');
}
console.log('Agent runtime migration verified: run/step tables, forced RLS, append-only trigger, retention purge compatibility, stale recovery, and least-privilege grants.');
