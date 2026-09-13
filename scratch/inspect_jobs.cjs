require('dotenv').config();
const { withTenantContext } = require('./packages/shared/dist/index.js');

async function main() {
  await withTenantContext('ca785d0f-cab4-413d-a7d4-345aba3250af', async (sql) => {
    const jobs = await sql`
      SELECT j.id, j.media_attachment_id, j.status, j.error_details, m.whatsapp_media_id, c.whatsapp_connection_id
      FROM media_processing_jobs j
      JOIN conversation_media_attachments m ON m.id = j.media_attachment_id
      LEFT JOIN conversations c ON c.id = m.conversation_id
      WHERE j.tenant_id = 'ca785d0f-cab4-413d-a7d4-345aba3250af'
    `;
    console.log('Found jobs:', jobs);
  });
  process.exit(0);
}
main();
