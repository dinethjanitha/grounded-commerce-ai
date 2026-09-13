const path = require('node:path');
require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { withTenantContext } = require('d:/01 TrpleWLabs/chatbot/packages/shared/dist/index.js');

async function check() {
  const convId = '178c6d74-49a8-403f-8497-4adcc6e0664e';
  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';
  console.log('Tenant:', tenantId);

  await withTenantContext(tenantId, async (tsql) => {
    const messages = await tsql`
      SELECT *
      FROM messages
      WHERE conversation_id = ${convId}
      ORDER BY sequence_number ASC
    `;
    for (const m of messages) {
      console.log(`\n=== Seq ${m.sequence_number} [${m.role}] ===`);
      console.log('Content:', m.content);
      console.log('Safe Diagnostics:', JSON.stringify(m.safe_diagnostics, null, 2));
      console.log('Fallback:', JSON.stringify(m.fallback, null, 2));
    }
  });

  process.exit(0);
}

check().catch(console.error);
