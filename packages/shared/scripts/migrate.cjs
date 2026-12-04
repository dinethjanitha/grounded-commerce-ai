const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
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

function quoteIdentifier(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function quoteLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function decryptSecret(value, encryptionKey) {
  const [iv, tag, encrypted] = String(value).split('.');
  if (!iv || !tag || !encrypted) throw new Error('Encrypted secret is invalid.');
  const key = crypto.createHash('sha256').update(encryptionKey).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

function encryptedSecret(value, encryptionKey, legacyEncryptionKey) {
  if (!value) return value;
  if (value.split('.').length === 3) {
    try {
      decryptSecret(value, encryptionKey);
      return value;
    } catch (currentKeyError) {
      if (!legacyEncryptionKey || legacyEncryptionKey === encryptionKey) throw currentKeyError;
      const plaintext = decryptSecret(value, legacyEncryptionKey);
      value = plaintext;
    }
  }
  const key = crypto.createHash('sha256').update(encryptionKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

async function migrate() {
  const migrationDatabaseUrl = requireEnvironment('MIGRATION_DATABASE_URL');
  const applicationDatabaseUrl = new URL(requireEnvironment('DATABASE_URL'));
  const applicationRole = process.env.APP_DB_USER || decodeURIComponent(applicationDatabaseUrl.username);
  const applicationPassword = process.env.APP_DB_PASSWORD || decodeURIComponent(applicationDatabaseUrl.password);

  if (!applicationRole || !applicationPassword) {
    throw new Error('APP_DB_USER and APP_DB_PASSWORD are required to provision the application role.');
  }

  if (decodeURIComponent(applicationDatabaseUrl.username) !== applicationRole) {
    throw new Error('DATABASE_URL username must match APP_DB_USER.');
  }

  if (applicationRole.toLowerCase() === 'postgres') {
    throw new Error('The application database role must not be the postgres superuser.');
  }

  if (process.env.NODE_ENV === 'production' && !process.env.MFA_ENCRYPTION_KEY) {
    throw new Error('MFA_ENCRYPTION_KEY is required for production migrations.');
  }
  const encryptionKey = process.env.MFA_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!encryptionKey || encryptionKey.length < 32) {
    throw new Error('MFA_ENCRYPTION_KEY or JWT_SECRET with at least 32 characters is required to encrypt platform secrets.');
  }

  const adminSql = postgres(migrationDatabaseUrl, { max: 1 });
  const roleIdentifier = quoteIdentifier(applicationRole);
  const passwordLiteral = quoteLiteral(applicationPassword);
  const migrationsDirectory = path.join(repositoryRoot, 'packages/shared/src/db/migrations');
  const migrations = fs
    .readdirSync(migrationsDirectory)
    .filter((fileName) => /^\d{4}_.+\.sql$/.test(fileName))
    .sort()
    .map((fileName) => {
      const sql = fs.readFileSync(path.join(migrationsDirectory, fileName), 'utf8');
      return {
        fileName,
        sql,
        checksum: crypto.createHash('sha256').update(sql).digest('hex'),
      };
    });

  try {
    await adminSql.begin(async (sql) => {
      const existingRoles = await sql`SELECT 1 FROM pg_roles WHERE rolname = ${applicationRole}`;

      if (existingRoles.length === 0) {
        await sql.unsafe(
          `CREATE ROLE ${roleIdentifier} WITH LOGIN PASSWORD ${passwordLiteral} ` +
          'NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS'
        );
      } else {
        await sql.unsafe(
          `ALTER ROLE ${roleIdentifier} WITH LOGIN PASSWORD ${passwordLiteral} ` +
          'NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS'
        );
      }

    });

    await adminSql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `;

    const appliedMigrations = await adminSql`SELECT name, checksum FROM schema_migrations`;
    const appliedByName = new Map(
      appliedMigrations.map((migration) => [migration.name, migration.checksum.trim()])
    );

    for (const migration of migrations) {
      const appliedChecksum = appliedByName.get(migration.fileName);
      if (appliedChecksum) {
        const lfChecksum = crypto.createHash('sha256').update(migration.sql.replace(/\r\n/g, '\n')).digest('hex');
        if (appliedChecksum !== migration.checksum && appliedChecksum !== lfChecksum) {
          throw new Error(`Applied migration ${migration.fileName} has been modified.`);
        }
        continue;
      }

      await adminSql.begin(async (sql) => {
        await sql.unsafe(migration.sql);
        await sql`
          INSERT INTO schema_migrations (name, checksum)
          VALUES (${migration.fileName}, ${migration.checksum})
        `;
      });
      console.log(`Applied migration ${migration.fileName}.`);
    }

    await adminSql.begin(async (sql) => {
      const locations = [
        ['platform_admins', await sql`SELECT id, mfa_secret FROM platform_admins`],
        ['platform_admin_invitations', await sql`SELECT id, mfa_secret FROM platform_admin_invitations`],
        ['platform_admin_mfa_resets', await sql`SELECT id, mfa_secret FROM platform_admin_mfa_resets`],
      ];
      for (const [table, rows] of locations) {
        for (const row of rows) {
          const protectedValue = encryptedSecret(row.mfa_secret, encryptionKey, process.env.JWT_SECRET);
          if (protectedValue !== row.mfa_secret) {
            await sql.unsafe(`UPDATE ${quoteIdentifier(table)} SET mfa_secret = $1 WHERE id = $2`, [protectedValue, row.id]);
          }
        }
      }
    });

    await adminSql.begin(async (sql) => {

      await sql.unsafe(`REVOKE ALL ON SCHEMA public FROM ${roleIdentifier}`);
      await sql.unsafe(`GRANT USAGE ON SCHEMA public TO ${roleIdentifier}`);
      await sql.unsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roleIdentifier}`);
      await sql.unsafe(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ` +
        'tenants, users, documents, conversations, messages, conversation_customers, conversation_identities, message_citations, conversation_summaries, conversation_events, tenant_assistant_profiles, conversation_agent_states, assistant_turn_decisions, conversion_events, api_keys, usage_logs, usage_request_ledger, refresh_tokens, auth_tokens, ' +
        'plan_entitlements, platform_plan_catalog, platform_plan_prices, tenant_subscriptions, tenant_invitations, platform_admins, platform_refresh_tokens, ' +
        'platform_mfa_challenges, platform_admin_invitations, platform_admin_mfa_resets, ' +
        'platform_email_outbox, platform_auth_tokens, email_outbox, ' +
        'knowledge_items, knowledge_item_versions, knowledge_jobs, document_ingestion_jobs, tenant_assistant_behavior_policies, ' +
        'catalog_imports, catalog_import_rows, catalog_product_sources, ' +
        'faq_imports, faq_import_pairs, faq_sources, ' +
        'document_imports, document_import_chunks, document_knowledge_sources, ' +
        'embedding_index_generations, knowledge_indexed_revisions, knowledge_lexical_chunks, agent_operational_profiles, agent_runtime_runs, agent_runtime_steps, ' +
        'conversation_queues, queue_agent_eligibility, tenant_handoff_policies, handoff_requests, conversation_assignments, conversation_internal_notes, conversation_tags, conversation_tag_links, conversation_operational_events, assignment_operation_keys, takeover_transition_operations, conversation_transfer_intents, conversation_claim_operations, human_message_operations, human_message_deliveries, human_message_delivery_attempts, conversation_supervisor_operations, realtime_tickets, realtime_outbox, dashboard_notifications, operational_analytics_episodes, widget_installations, widget_anonymous_sessions, widget_lead_config_versions, widget_lead_captures, widget_lead_operations, widget_lead_lifecycle_events, tenant_whatsapp_connections, whatsapp_outbound_deliveries, ' +
        'tenant_bank_accounts, commerce_orders, conversation_media_attachments, bank_slip_verifications, media_processing_jobs, tenant_commerce_settings, tenant_media_assets ' +
        `TO ${roleIdentifier}`
      );
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE knowledge_item_versions FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE usage_logs FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE usage_request_ledger FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE conversations, messages, conversation_customers, conversation_identities, message_citations, conversation_summaries, conversation_events FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE conversation_events FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE conversation_assignments FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE conversation_internal_notes, conversation_operational_events FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE handoff_requests FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE tenant_handoff_policies FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE assignment_operation_keys FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE takeover_transition_operations FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE conversation_transfer_intents FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE conversation_claim_operations, human_message_operations, conversation_supervisor_operations FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE human_message_deliveries, human_message_delivery_attempts FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE realtime_outbox FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE realtime_tickets, dashboard_notifications FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE operational_analytics_episodes FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE agent_runtime_runs, agent_runtime_steps FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE agent_runtime_steps FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE widget_installations, widget_anonymous_sessions FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE, DELETE ON TABLE widget_lead_config_versions, widget_lead_operations, widget_lead_lifecycle_events FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE tenant_assistant_profiles, tenant_assistant_behavior_policies, conversation_agent_states, assistant_turn_decisions, conversion_events FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE UPDATE ON TABLE assistant_turn_decisions, conversion_events FROM ${roleIdentifier}`);
      await sql.unsafe(`GRANT SELECT, INSERT, UPDATE ON TABLE document_ingestion_jobs TO ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE document_ingestion_jobs FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE catalog_imports, catalog_import_rows, catalog_product_sources FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE faq_imports, faq_import_pairs, faq_sources FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE document_imports, document_import_chunks, document_knowledge_sources FROM ${roleIdentifier}`);
      await sql.unsafe(`REVOKE DELETE ON TABLE embedding_index_generations, knowledge_indexed_revisions FROM ${roleIdentifier}`);
      await sql.unsafe(`GRANT SELECT, INSERT ON TABLE audit_logs, auth_events, platform_auth_events TO ${roleIdentifier}`);
      await sql.unsafe(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roleIdentifier}`);
      await sql.unsafe(
        `GRANT EXECUTE ON FUNCTION get_auth_user_by_email(TEXT) TO ${roleIdentifier}`
      );
      await sql.unsafe(
        `GRANT EXECUTE ON FUNCTION tenant_domain_exists(TEXT) TO ${roleIdentifier}`
      );
      await sql.unsafe(
        `GRANT EXECUTE ON FUNCTION get_api_key_context(TEXT) TO ${roleIdentifier}`
      );
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION get_access_context(UUID, UUID) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION get_invitation_context(TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION get_auth_token_context(TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_admin_is_authorized() TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_admin_has_role(TEXT[]) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_admin_can_operate() TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_list_tenants(TEXT, INTEGER, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_get_tenant(UUID) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_set_tenant_status(UUID, TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_set_tenant_plan(UUID, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_list_audit_logs(UUID, INTEGER, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_search_audit_logs(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_write_staff_audit(TEXT, TEXT, UUID, JSONB, JSONB, TEXT, TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_write_identity_audit(UUID, TEXT, JSONB, JSONB, TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_tenant_email_outbox(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION complete_tenant_email_outbox(UUID, BOOLEAN, TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_platform_email_outbox(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION complete_platform_email_outbox(UUID, BOOLEAN, TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_csv_ingestion_job(TEXT, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_faq_ingestion_job(TEXT, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_document_ingestion_job(TEXT, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_knowledge_job(TEXT, UUID, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION heartbeat_knowledge_job(UUID, UUID, TEXT, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION reconcile_embedding_generation(UUID) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION activate_embedding_generation_if_ready(UUID) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION platform_usage_breakdown(TIMESTAMPTZ, TIMESTAMPTZ, UUID) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION purge_expired_conversations(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_routing_tenants(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT USAGE, SELECT ON SEQUENCE realtime_outbox_cursor_seq TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_realtime_outbox(UUID, INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION consume_realtime_ticket(TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION complete_realtime_outbox(BIGINT, UUID, BOOLEAN, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION purge_realtime_history(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION realtime_outbox_health() TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_module5_reconciliation_tenants(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_human_delivery_tenants(INTEGER) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION resolve_public_widget_installation(TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION resolve_widget_anonymous_session(TEXT, TEXT) TO ${roleIdentifier}`);
      await sql.unsafe(`GRANT EXECUTE ON FUNCTION claim_media_processing_job(TEXT, INTEGER) TO ${roleIdentifier}`);
    });

    const roles = await adminSql`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = ${applicationRole}
    `;
    const role = roles[0];

    if (!role || role.rolsuper || role.rolbypassrls) {
      throw new Error('Application role provisioning failed the RLS safety check.');
    }

    console.log(
      `Database migrations completed with RLS-safe role "${applicationRole}" ` +
      `(${migrations.length} migration files verified).`
    );
  } finally {
    await adminSql.end();
  }
}

migrate().catch((error) => {
  console.error('Database migration failed:', error.message || error.code || 'Unknown migration error.');
  if (error.detail) console.error('Detail:', error.detail);
  if (error.where) console.error('Where:', error.where);
  process.exit(1);
});
