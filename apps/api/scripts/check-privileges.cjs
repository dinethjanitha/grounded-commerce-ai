const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const postgres = require('postgres');

const sql = postgres(process.env.MIGRATION_DATABASE_URL);
async function run() {
  const tablePrivs = await sql`
    SELECT grantee, table_name, privilege_type
    FROM information_schema.role_table_grants
    WHERE table_name IN ('tenant_whatsapp_connections', 'whatsapp_outbound_deliveries')
      AND grantee = 'ai_saas_app';
  `;
  console.log('ai_saas_app table privileges:', tablePrivs);

  const funcPrivs = await sql`
    SELECT routine_name, grantee, privilege_type
    FROM information_schema.routine_privileges
    WHERE routine_name IN ('resolve_whatsapp_connection', 'claim_whatsapp_outbound_tenants')
      AND grantee = 'ai_saas_app';
  `;
  console.log('ai_saas_app function privileges:', funcPrivs);

  process.exit(0);
}
run();
