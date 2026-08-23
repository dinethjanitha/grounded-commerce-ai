const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');

const repositoryRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(repositoryRoot, '.env') });

function requireEnvironment(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

async function withTenant(sql, tenantId, callback) {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    return callback(tx);
  });
}

async function verifyRls() {
  const adminSql = postgres(requireEnvironment('MIGRATION_DATABASE_URL'), { max: 1 });
  const appSql = postgres(requireEnvironment('DATABASE_URL'), { max: 1 });
  const suffix = crypto.randomBytes(8).toString('hex');
  let tenantA;
  let tenantB;

  try {
    const roles = await appSql`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
    `;
    const role = roles[0];
    if (!role || role.rolsuper || role.rolbypassrls) {
      throw new Error('Application connection is using a role that can bypass RLS.');
    }
    const routingClaimAcl = await appSql`
      SELECT has_function_privilege(current_user, 'claim_routing_tenants(integer)', 'EXECUTE') AS can_execute
    `;
    if (!routingClaimAcl[0]?.can_execute) {
      throw new Error('Routing worker tenant-claim function is not executable by the application role.');
    }

    const policyTables = await adminSql`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
        )
      ORDER BY c.relname
    `;
    const unsafeTenantTables = policyTables.filter((table) => !table.relrowsecurity || !table.relforcerowsecurity);
    if (unsafeTenantTables.length) {
      throw new Error(`Tenant tables without ENABLE/FORCE RLS: ${unsafeTenantTables.map((table) => table.relname).join(', ')}`);
    }
    const acl = await appSql`
      SELECT has_table_privilege(current_user, 'document_ingestion_jobs', 'SELECT') AS can_select,
             has_table_privilege(current_user, 'document_ingestion_jobs', 'INSERT') AS can_insert,
             has_table_privilege(current_user, 'document_ingestion_jobs', 'UPDATE') AS can_update,
             has_table_privilege(current_user, 'document_ingestion_jobs', 'DELETE') AS can_delete
    `;
    if (!acl[0]?.can_select || !acl[0]?.can_insert || !acl[0]?.can_update || acl[0]?.can_delete) {
      throw new Error('Document ingestion job ACL is not least-privilege compliant.');
    }
    const catalogAcl = await appSql`
      SELECT table_name,
        has_table_privilege(current_user, table_name, 'SELECT') AS can_select,
        has_table_privilege(current_user, table_name, 'INSERT') AS can_insert,
        has_table_privilege(current_user, table_name, 'UPDATE') AS can_update,
        has_table_privilege(current_user, table_name, 'DELETE') AS can_delete
      FROM (VALUES ('catalog_imports'), ('catalog_import_rows'), ('catalog_product_sources')) AS tables(table_name)
    `;
    if (catalogAcl.length !== 3 || catalogAcl.some((table) => !table.can_select || !table.can_insert || !table.can_update || table.can_delete)) {
      throw new Error('Catalog import ACL is not least-privilege compliant.');
    }
    const catalogTenantForeignKeys = await adminSql`
      SELECT conname FROM pg_constraint
      WHERE contype = 'f' AND conname IN (
        'catalog_imports_tenant_job_fkey',
        'catalog_imports_tenant_confirmed_by_fkey',
        'catalog_imports_tenant_cancelled_by_fkey',
        'catalog_product_sources_tenant_knowledge_fkey',
        'catalog_product_sources_tenant_first_document_fkey',
        'catalog_product_sources_tenant_last_document_fkey',
        'catalog_product_sources_tenant_last_import_fkey'
      )
    `;
    if (catalogTenantForeignKeys.length !== 7) {
      throw new Error('Catalog relationships are not fully tenant-scoped.');
    }
    const faqAcl = await appSql`
      SELECT table_name,
        has_table_privilege(current_user, table_name, 'SELECT') AS can_select,
        has_table_privilege(current_user, table_name, 'INSERT') AS can_insert,
        has_table_privilege(current_user, table_name, 'UPDATE') AS can_update,
        has_table_privilege(current_user, table_name, 'DELETE') AS can_delete
      FROM (VALUES ('faq_imports'), ('faq_import_pairs'), ('faq_sources')) AS tables(table_name)
    `;
    if (faqAcl.length !== 3 || faqAcl.some((table) => !table.can_select || !table.can_insert || !table.can_update || table.can_delete)) {
      throw new Error('FAQ import ACL is not least-privilege compliant.');
    }
    const faqTenantForeignKeys = await adminSql`
      SELECT conname FROM pg_constraint
      WHERE contype = 'f' AND conname IN (
        'faq_imports_tenant_job_fkey', 'faq_imports_tenant_confirmed_by_fkey',
        'faq_imports_tenant_cancelled_by_fkey', 'faq_import_pairs_tenant_resolved_by_fkey',
        'faq_sources_tenant_knowledge_fkey', 'faq_sources_tenant_first_document_fkey',
        'faq_sources_tenant_last_document_fkey', 'faq_sources_tenant_last_import_fkey'
      )
    `;
    if (faqTenantForeignKeys.length !== 8) {
      throw new Error('FAQ relationships are not fully tenant-scoped.');
    }
    const documentImportAcl = await appSql`
      SELECT table_name,
        has_table_privilege(current_user, table_name, 'SELECT') AS can_select,
        has_table_privilege(current_user, table_name, 'INSERT') AS can_insert,
        has_table_privilege(current_user, table_name, 'UPDATE') AS can_update,
        has_table_privilege(current_user, table_name, 'DELETE') AS can_delete
      FROM (VALUES ('document_imports'), ('document_import_chunks'), ('document_knowledge_sources')) AS tables(table_name)
    `;
    if (documentImportAcl.length !== 3 || documentImportAcl.some((table) => !table.can_select || !table.can_insert || !table.can_update || table.can_delete)) {
      throw new Error('Document import ACL is not least-privilege compliant.');
    }
    const documentTenantForeignKeys = await adminSql`
      SELECT conname FROM pg_constraint WHERE contype='f' AND conname IN (
        'document_imports_tenant_document_fkey','document_imports_tenant_job_fkey',
        'document_imports_tenant_confirmed_by_fkey','document_imports_tenant_cancelled_by_fkey',
        'document_chunks_tenant_import_fkey','document_chunks_tenant_resolved_by_fkey',
        'document_sources_tenant_document_fkey','document_sources_tenant_knowledge_fkey','document_sources_tenant_import_fkey'
      )
    `;
    if (documentTenantForeignKeys.length !== 9) throw new Error('Document import relationships are not fully tenant-scoped.');
    const documentIdentityConstraints = await adminSql`
      SELECT conname FROM pg_constraint WHERE conname='document_sources_tenant_identity_unique'
    `;
    if (documentIdentityConstraints.length !== 1) throw new Error('Document source identity is not tenant-unique.');
    const indexAcl = await appSql`
      SELECT table_name,
        has_table_privilege(current_user,table_name,'SELECT') AS can_select,
        has_table_privilege(current_user,table_name,'INSERT') AS can_insert,
        has_table_privilege(current_user,table_name,'UPDATE') AS can_update,
        has_table_privilege(current_user,table_name,'DELETE') AS can_delete
      FROM (VALUES ('embedding_index_generations'),('knowledge_indexed_revisions')) AS tables(table_name)
    `;
    if (indexAcl.length !== 2 || indexAcl.some((table)=>!table.can_select || !table.can_insert || !table.can_update || table.can_delete)) {
      throw new Error('Embedding index ACL is not least-privilege compliant.');
    }
    const indexTenantForeignKeys = await adminSql`
      SELECT conname FROM pg_constraint WHERE contype='f' AND conname IN (
        'knowledge_jobs_tenant_item_fkey','knowledge_jobs_tenant_version_fkey',
        'indexed_revision_tenant_item_fkey','indexed_revision_tenant_version_fkey')
    `;
    if (indexTenantForeignKeys.length !== 4) throw new Error('Indexing relationships are not fully tenant-scoped.');
    const retrievalTables = await adminSql`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c WHERE c.relname='knowledge_lexical_chunks'
    `;
    if (retrievalTables.length !== 1 || !retrievalTables[0].relrowsecurity || !retrievalTables[0].relforcerowsecurity) {
      throw new Error('Retrieval lexical index does not enforce tenant RLS.');
    }
    const retrievalAcl = await appSql`
      SELECT has_table_privilege(current_user,'knowledge_lexical_chunks','SELECT') AS can_select,
        has_table_privilege(current_user,'knowledge_lexical_chunks','INSERT') AS can_insert,
        has_table_privilege(current_user,'knowledge_lexical_chunks','UPDATE') AS can_update,
        has_table_privilege(current_user,'knowledge_lexical_chunks','DELETE') AS can_delete
    `;
    if (!retrievalAcl[0]?.can_select || !retrievalAcl[0]?.can_insert || !retrievalAcl[0]?.can_update || !retrievalAcl[0]?.can_delete) {
      throw new Error('Retrieval lexical index ACL is incomplete.');
    }
    const usageAcl = await appSql`
      SELECT table_name,
        has_table_privilege(current_user, table_name, 'SELECT') AS can_select,
        has_table_privilege(current_user, table_name, 'INSERT') AS can_insert,
        has_table_privilege(current_user, table_name, 'UPDATE') AS can_update,
        has_table_privilege(current_user, table_name, 'DELETE') AS can_delete
      FROM (VALUES ('usage_logs'), ('usage_request_ledger')) AS tables(table_name)
    `;
    const historyAcl = usageAcl.find((table) => table.table_name === 'usage_logs');
    const ledgerAcl = usageAcl.find((table) => table.table_name === 'usage_request_ledger');
    if (!historyAcl?.can_select || !historyAcl?.can_insert || historyAcl?.can_update || historyAcl?.can_delete
      || !ledgerAcl?.can_select || !ledgerAcl?.can_insert || !ledgerAcl?.can_update || ledgerAcl?.can_delete) {
      throw new Error('Usage metering ACL is not least-privilege compliant.');
    }
    const conversationAcl = await appSql`
      SELECT table_name,
        has_table_privilege(current_user, table_name, 'SELECT') AS can_select,
        has_table_privilege(current_user, table_name, 'INSERT') AS can_insert,
        has_table_privilege(current_user, table_name, 'UPDATE') AS can_update,
        has_table_privilege(current_user, table_name, 'DELETE') AS can_delete
      FROM (VALUES ('conversation_customers'),('conversation_identities'),('conversations'),('messages'),
        ('message_citations'),('conversation_summaries'),('conversation_events')) AS tables(table_name)
    `;
    if (conversationAcl.length !== 7 || conversationAcl.some((table) => !table.can_select || !table.can_insert || table.can_delete)
      || conversationAcl.find((table) => table.table_name === 'conversation_events')?.can_update) {
      throw new Error('Conversation storage ACL is not least-privilege compliant.');
    }
    const orchestrationAcl = await appSql`
      SELECT table_name,has_table_privilege(current_user,table_name,'SELECT') AS can_select,
        has_table_privilege(current_user,table_name,'INSERT') AS can_insert,
        has_table_privilege(current_user,table_name,'UPDATE') AS can_update,
        has_table_privilege(current_user,table_name,'DELETE') AS can_delete
      FROM (VALUES ('tenant_assistant_profiles'),('tenant_assistant_behavior_policies'),('conversation_agent_states'),('assistant_turn_decisions'),('conversion_events')) AS tables(table_name)
    `;
    if(orchestrationAcl.length!==5||orchestrationAcl.some((table)=>!table.can_select||!table.can_insert||table.can_delete)
      ||orchestrationAcl.filter((table)=>['assistant_turn_decisions','conversion_events'].includes(table.table_name)).some((table)=>table.can_update)){
      throw new Error('Assistant orchestration ACL is not least-privilege compliant.');
    }
    const orchestrationRls = await adminSql`
      SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE relname IN ('tenant_assistant_profiles','tenant_assistant_behavior_policies','conversation_agent_states','assistant_turn_decisions','conversion_events')
    `;
    if(orchestrationRls.length!==5||orchestrationRls.some((table)=>!table.relrowsecurity||!table.relforcerowsecurity))throw new Error('Assistant orchestration tables do not enforce tenant RLS.');
    const conversationForeignKeys = await adminSql`
      SELECT conname FROM pg_constraint WHERE contype='f' AND conname IN (
        'conversation_identities_tenant_customer_fkey','conversation_identities_tenant_user_fkey',
        'conversations_tenant_customer_fkey','conversations_tenant_identity_fkey','conversations_tenant_creator_fkey',
        'messages_tenant_conversation_fkey','messages_tenant_usage_fkey','message_citations_tenant_message_fkey',
        'message_citations_tenant_item_fkey','message_citations_tenant_revision_fkey',
        'conversation_summaries_tenant_conversation_fkey','conversation_events_tenant_conversation_fkey')
    `;
    if (conversationForeignKeys.length !== 12) throw new Error('Conversation relationships are not fully tenant-scoped.');
    const retrievalForeignKeys = await adminSql`
      SELECT conname FROM pg_constraint WHERE contype='f' AND conname IN
        ('lexical_chunk_tenant_item_fkey','lexical_chunk_tenant_version_fkey')
    `;
    if (retrievalForeignKeys.length !== 2) throw new Error('Retrieval relationships are not tenant-scoped.');

    [tenantA] = await adminSql`
      INSERT INTO tenants (name, domain)
      VALUES (${`RLS Tenant A ${suffix}`}, ${`rls-a-${suffix}.test`})
      RETURNING id
    `;
    [tenantB] = await adminSql`
      INSERT INTO tenants (name, domain)
      VALUES (${`RLS Tenant B ${suffix}`}, ${`rls-b-${suffix}.test`})
      RETURNING id
    `;

    await adminSql`
      INSERT INTO documents (tenant_id, title, source_type, status)
      VALUES
        (${tenantA.id}, 'Tenant A Document', 'faq', 'indexed'),
        (${tenantB.id}, 'Tenant B Document', 'faq', 'indexed')
    `;

    const [agentA] = await adminSql`
      INSERT INTO users (tenant_id, email, password_hash, full_name, role)
      VALUES (${tenantA.id}, ${`agent-a-${suffix}@example.test`}, 'test-hash', 'Agent A', 'agent')
      RETURNING id
    `;
    const [agentB] = await adminSql`
      INSERT INTO users (tenant_id, email, password_hash, full_name, role)
      VALUES (${tenantB.id}, ${`agent-b-${suffix}@example.test`}, 'test-hash', 'Agent B', 'agent')
      RETURNING id
    `;
    const [conversationA] = await adminSql`
      INSERT INTO conversations (tenant_id, channel, customer_identifier, assigned_agent_id)
      VALUES (${tenantA.id}, 'web', ${`customer-${suffix}`}, ${agentA.id})
      RETURNING id
    `;

    let crossTenantAgentRejected = false;
    try {
      await adminSql`
        INSERT INTO conversations (tenant_id, channel, customer_identifier, assigned_agent_id)
        VALUES (${tenantA.id}, 'web', ${`forbidden-agent-${suffix}`}, ${agentB.id})
      `;
    } catch (error) {
      crossTenantAgentRejected = error.code === '23503';
    }
    if (!crossTenantAgentRejected) {
      throw new Error('Cross-tenant assigned agent relationship was not rejected.');
    }

    let crossTenantMessageRejected = false;
    try {
      await adminSql`
        INSERT INTO messages (tenant_id, conversation_id, sender_type, content, sequence_number, role)
        VALUES (${tenantB.id}, ${conversationA.id}, 'customer', 'Forbidden relationship', 1, 'customer')
      `;
    } catch (error) {
      crossTenantMessageRejected = error.code === '23503';
    }
    if (!crossTenantMessageRejected) {
      throw new Error('Cross-tenant message relationship was not rejected.');
    }

    const rowsWithoutContext = await appSql`SELECT id FROM documents`;
    if (rowsWithoutContext.length !== 0) {
      throw new Error('Tenant rows were visible without a tenant context.');
    }

    const tenantARows = await withTenant(appSql, tenantA.id, (tx) =>
      tx`SELECT tenant_id, title FROM documents ORDER BY title`
    );
    if (tenantARows.length !== 1 || tenantARows[0].tenant_id !== tenantA.id) {
      throw new Error('Tenant A could read rows belonging to another tenant.');
    }

    const [usageLedger] = await withTenant(appSql, tenantA.id, (tx) => tx`
      INSERT INTO usage_request_ledger
        (tenant_id, operation_id, operation_type, quota_month)
      VALUES (${tenantA.id}, ${crypto.randomUUID()}, 'assistant_response', DATE_TRUNC('month', CURRENT_DATE)::DATE)
      RETURNING id
    `);
    const [usageRow] = await withTenant(appSql, tenantA.id, (tx) => tx`
      INSERT INTO usage_logs
        (tenant_id, request_ledger_id, attempt_number, operation_type, provider, model,
         status, prompt_tokens, completion_tokens, total_tokens, provider_cost_usd,
         cost_calculation_status, pricing_currency, latency_ms)
      VALUES (${tenantA.id}, ${usageLedger.id}, 1, 'assistant_response', 'deterministic',
        'deterministic-grounded-v1', 'completed', 0, 0, 0, 0, 'not_applicable', 'USD', 1)
      RETURNING id
    `);
    const hiddenUsage = await withTenant(appSql, tenantB.id, (tx) => tx`SELECT id FROM usage_logs WHERE id = ${usageRow.id}`);
    if (hiddenUsage.length !== 0) throw new Error('Tenant usage history leaked across tenant RLS.');
    let appendOnlyRejected = false;
    try {
      await withTenant(appSql, tenantA.id, (tx) => tx`UPDATE usage_logs SET latency_ms = 2 WHERE id = ${usageRow.id}`);
    } catch (error) { appendOnlyRejected = error.code === '42501' || error.code === '55000'; }
    if (!appendOnlyRejected) throw new Error('Usage history update was not rejected.');

    const tenantRegistryRows = await withTenant(appSql, tenantA.id, (tx) =>
      tx`SELECT id, domain FROM tenants`
    );
    if (tenantRegistryRows.length !== 1 || tenantRegistryRows[0].id !== tenantA.id) {
      throw new Error('Tenant A could read another tenant registry record.');
    }

    let crossTenantInsertRejected = false;
    try {
      await withTenant(appSql, tenantA.id, (tx) =>
        tx`
          INSERT INTO documents (tenant_id, title, source_type)
          VALUES (${tenantB.id}, 'Forbidden Cross-Tenant Insert', 'faq')
        `
      );
    } catch (error) {
      crossTenantInsertRejected = error.code === '42501';
    }
    if (!crossTenantInsertRejected) {
      throw new Error('Cross-tenant INSERT was not rejected by RLS.');
    }

    const updateResult = await withTenant(appSql, tenantA.id, (tx) =>
      tx`UPDATE documents SET title = 'Forbidden Update' WHERE tenant_id = ${tenantB.id}`
    );
    if (updateResult.count !== 0) {
      throw new Error('Tenant A updated Tenant B data.');
    }

    const deleteResult = await withTenant(appSql, tenantA.id, (tx) =>
      tx`DELETE FROM documents WHERE tenant_id = ${tenantB.id}`
    );
    if (deleteResult.count !== 0) {
      throw new Error('Tenant A deleted Tenant B data.');
    }

    console.log(`RLS verification passed for role "${role.rolname}".`);
    console.log(
      'Verified: no-context isolation, tenant reads, write isolation, cross-tenant foreign keys, and routing worker function ACL.'
    );
  } finally {
    if (tenantA || tenantB) {
      const tenantIds = [tenantA?.id, tenantB?.id].filter(Boolean);
      await adminSql`DELETE FROM tenants WHERE id = ANY(${tenantIds}::uuid[])`;
    }
    await Promise.all([adminSql.end(), appSql.end()]);
  }
}

verifyRls().catch((error) => {
  console.error('RLS verification failed:', error.message);
  process.exit(1);
});
