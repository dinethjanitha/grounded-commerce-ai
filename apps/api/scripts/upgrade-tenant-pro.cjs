const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const postgres = require('postgres');

const sql = postgres(process.env.MIGRATION_DATABASE_URL);
async function run() {
  await sql`UPDATE tenants SET plan_tier = 'pro' WHERE id = 'ca785d0f-cab4-413d-a7d4-345aba3250af'`;
  const [tenant] = await sql`SELECT id, name, plan_tier FROM tenants WHERE id = 'ca785d0f-cab4-413d-a7d4-345aba3250af'`;
  console.log('Updated tenant:', tenant);
  process.exit(0);
}
run();
