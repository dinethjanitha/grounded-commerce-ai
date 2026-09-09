const fs = require('node:fs');
const path = require('node:path');
const migration = path.resolve(__dirname, '../../../packages/shared/src/db/migrations/0069_agent_runtime_telemetry.sql');
const sql = fs.readFileSync(migration, 'utf8');
for (const token of ['CREATE TABLE agent_runtime_runs', 'CREATE TABLE agent_runtime_steps', 'FORCE ROW LEVEL SECURITY', 'agent_runtime_steps_append_only', 'recover_stale_agent_runtime_runs']) {
  if (!sql.includes(token)) throw new Error(`Migration missing required hardening: ${token}`);
}
if (sql.includes('GRANT ALL') || sql.includes('TO PUBLIC')) throw new Error('Migration contains broad privileges.');
console.log('Agent runtime migration verified: run/step tables, forced RLS, append-only trigger, stale recovery, and least-privilege grants.');
