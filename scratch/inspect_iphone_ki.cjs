require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { withTenantContext } = require('d:/01 TrpleWLabs/chatbot/packages/shared/dist/index.js');

async function inspectEvidence() {
  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';
  await withTenantContext(tenantId, async (sql) => {
    const items = await sql`
      SELECT *
      FROM knowledge_items
      WHERE tenant_id = ${tenantId} AND (id = '7a535ca9-10f4-4903-ae6a-6892b501cfad' OR id = 'd67ca1b8-a0fb-4641-ad80-66b93751389b')
    `;
    items.forEach(item => {
      console.log(`\n=== [${item.kind}] ${item.title} (${item.id}) ===`);
      console.log('Metadata:', JSON.stringify(item.metadata, null, 2));
    });

    const chunks = await sql`
      SELECT chunk_id, knowledge_item_id, content
      FROM knowledge_chunks
      WHERE tenant_id = ${tenantId} AND (knowledge_item_id = '7a535ca9-10f4-4903-ae6a-6892b501cfad' OR knowledge_item_id = 'd67ca1b8-a0fb-4641-ad80-66b93751389b')
    `;
    chunks.forEach(c => {
      console.log(`\n--- Chunk for ${c.knowledge_item_id} (${c.chunk_id}):`);
      console.log(c.content);
    });
  });
  process.exit(0);
}

inspectEvidence().catch(console.error);
