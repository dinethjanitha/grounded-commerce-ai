import crypto from 'node:crypto';
import { getDbClient, withTenantContext } from '@ai-saas/shared';
import { ConversationService } from '../conversations/conversation.service.js';

export const WIDGET_CONTRACT_VERSION = 'widget-v1' as const;
const PUBLIC_KEY_PATTERN = /^wpk_[A-Za-z0-9_-]{32}$/;
const SESSION_PATTERN = /^wst_[A-Za-z0-9_-]{43}$/;

export type WidgetConfigInput = {
  assistant_name?: string; default_locale?: string; supported_locales?: string[];
  theme?: { primary?: string; foreground?: string; background?: string };
};

export interface WidgetAuditContext { actorId: string; actorRole: string; ipAddress?: string; requestId?: string }

function digest(value: string) { return crypto.createHash('sha256').update(value).digest('hex'); }
function randomKey(prefix: 'wpk_' | 'wst_') { return prefix + crypto.randomBytes(prefix === 'wpk_' ? 24 : 32).toString('base64url'); }

export function normalizeWidgetOrigin(value: string, allowDevelopmentLoopback = process.env.NODE_ENV !== 'production') {
  if (!value || value === 'null' || value.includes('*') || value.length > 300) throw new Error('Widget is unavailable.');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Widget is unavailable.'); }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Widget is unavailable.');
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(allowDevelopmentLoopback && loopback && url.protocol === 'http:')) throw new Error('Widget is unavailable.');
  return url.origin;
}

function safeConfig(input: WidgetConfigInput = {}) {
  const color = (value: unknown, fallback: string) => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
  const locales = Array.isArray(input.supported_locales) ? input.supported_locales.filter((v) => /^(?:en|si|si-Latn|ta|ta-Latn)$/.test(v)).slice(0, 10) : ['en','si','si-Latn','ta','ta-Latn'];
  const defaultLocale = typeof input.default_locale === 'string' && locales.includes(input.default_locale) ? input.default_locale : locales[0] || 'en';
  return {
    assistant_name: typeof input.assistant_name === 'string' ? input.assistant_name.trim().slice(0, 80) || 'Assistant' : 'Assistant',
    default_locale: defaultLocale, supported_locales: locales.length ? locales : ['en','si','si-Latn','ta','ta-Latn'],
    theme: { primary: color(input.theme?.primary, '#166534'), foreground: color(input.theme?.foreground, '#111827'), background: color(input.theme?.background, '#ffffff') },
    capabilities: { session_bootstrap: true },
  };
}

async function audit(sql: any, tenantId: string, context: WidgetAuditContext, action: string, targetId: string, previousState: unknown, newState: unknown) {
  await sql`INSERT INTO audit_logs (tenant_id,actor_type,actor_id,action,target_type,target_id,previous_state,new_state,ip_address,request_id)
    VALUES (${tenantId},'tenant_user',${context.actorId},${action},'widget_installation',${targetId},${previousState ? sql.json(previousState) : null},${newState ? sql.json(newState) : null},${context.ipAddress || null},${context.requestId || null})`;
}

export class WidgetService {
  static validKey(key: string) { return PUBLIC_KEY_PATTERN.test(key); }

  static async resolveSession(credential: string, origin: string) {
    if (!SESSION_PATTERN.test(credential)) throw new Error('Widget session is unavailable.');
    const normalizedOrigin = normalizeWidgetOrigin(origin);
    const rows = await getDbClient()`SELECT * FROM resolve_widget_anonymous_session(${digest(credential)},${normalizedOrigin})`;
    if (!rows[0]) throw new Error('Widget session is unavailable.');
    return rows[0];
  }

  static async resolve(key: string, origin: string) {
    if (!this.validKey(key)) throw new Error('Widget is unavailable.');
    const normalizedOrigin = normalizeWidgetOrigin(origin);
    const rows = await getDbClient()`SELECT * FROM resolve_public_widget_installation(${digest(key)}, ${normalizedOrigin})`;
    if (!rows[0]) throw new Error('Widget is unavailable.');
    return { row: rows[0], normalizedOrigin };
  }

  static async publicConfig(key: string, origin: string) {
    const { row } = await this.resolve(key, origin);
    const config = safeConfig(row.public_config as WidgetConfigInput);
    return { contract_version: WIDGET_CONTRACT_VERSION, available: true, company_name: row.company_name, ...config };
  }

  static async list(tenantId: string) {
    return withTenantContext(tenantId, async (sql) => sql`SELECT i.id,i.label,i.public_key_prefix,i.allowed_origins,i.public_config,i.contract_version,i.enabled,i.revoked_at,i.created_at,i.updated_at,i.rotated_at,
      CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('enabled',c.enabled,'name',jsonb_build_object('enabled',c.name_enabled,'required',c.name_required),'email',jsonb_build_object('enabled',c.email_enabled,'required',c.email_required),'phone',jsonb_build_object('enabled',c.phone_enabled,'required',c.phone_required),'disclosure_text',c.disclosure_text,'purpose_text',c.purpose_text,'privacy_policy_url',c.privacy_policy_url,'version',c.version) END AS lead_capture
      FROM widget_installations i LEFT JOIN widget_lead_config_versions c ON c.tenant_id=i.tenant_id AND c.id=i.current_lead_config_id WHERE i.tenant_id=${tenantId} ORDER BY i.created_at DESC LIMIT 50`);
  }

  static async create(tenantId: string, input: { label: string; allowed_origins: string[]; public_config?: WidgetConfigInput }, context: WidgetAuditContext) {
    const key = randomKey('wpk_');
    const origins = [...new Set(input.allowed_origins.map((v) => normalizeWidgetOrigin(v)))];
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`INSERT INTO widget_installations (tenant_id,label,key_lookup_hash,public_key_prefix,allowed_origins,public_config,created_by,updated_by)
        VALUES (${tenantId},${input.label.trim()},${digest(key)},${key.slice(0, 12)},${origins},${sql.json(safeConfig(input.public_config))},${context.actorId},${context.actorId})
        RETURNING id,label,public_key_prefix,allowed_origins,public_config,contract_version,enabled,revoked_at,created_at,updated_at,rotated_at`;
      await audit(sql, tenantId, context, 'widget.installation.created', row.id, null, { label: row.label, allowed_origins: origins });
      return { installation: row, publishable_key: key };
    });
  }

  static async update(tenantId: string, id: string, input: { label?: string; allowed_origins?: string[]; public_config?: WidgetConfigInput; enabled?: boolean }, context: WidgetAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [before] = await sql`SELECT id,label,allowed_origins,public_config,enabled,revoked_at FROM widget_installations WHERE tenant_id=${tenantId} AND id=${id} FOR UPDATE`;
      if (!before || before.revoked_at) throw new Error('Widget installation was not found.');
      const origins = input.allowed_origins ? [...new Set(input.allowed_origins.map((v) => normalizeWidgetOrigin(v)))] : before.allowed_origins;
      const config = input.public_config ? safeConfig(input.public_config) : before.public_config;
      const [row] = await sql`UPDATE widget_installations SET label=${input.label?.trim() || before.label},allowed_origins=${origins},public_config=${sql.json(config)},enabled=${input.enabled ?? before.enabled},updated_by=${context.actorId},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${id}
        RETURNING id,label,public_key_prefix,allowed_origins,public_config,contract_version,enabled,revoked_at,created_at,updated_at,rotated_at`;
      await audit(sql, tenantId, context, 'widget.installation.updated', id, before, row);
      return row;
    });
  }

  static async rotate(tenantId: string, id: string, context: WidgetAuditContext) {
    const key = randomKey('wpk_');
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`UPDATE widget_installations SET key_lookup_hash=${digest(key)},public_key_prefix=${key.slice(0,12)},rotated_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,updated_by=${context.actorId} WHERE tenant_id=${tenantId} AND id=${id} AND revoked_at IS NULL RETURNING id,label,public_key_prefix,allowed_origins,public_config,contract_version,enabled,revoked_at,created_at,updated_at,rotated_at`;
      if (!row) throw new Error('Widget installation was not found.');
      await sql`UPDATE widget_anonymous_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND installation_id=${id} AND revoked_at IS NULL`;
      await audit(sql, tenantId, context, 'widget.installation.key_rotated', id, null, { public_key_prefix: row.public_key_prefix });
      return { installation: row, publishable_key: key };
    });
  }

  static async revoke(tenantId: string, id: string, context: WidgetAuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`UPDATE widget_installations SET enabled=FALSE,revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,updated_by=${context.actorId} WHERE tenant_id=${tenantId} AND id=${id} AND revoked_at IS NULL RETURNING id`;
      if (!row) throw new Error('Widget installation was not found.');
      await sql`UPDATE widget_anonymous_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND installation_id=${id} AND revoked_at IS NULL`;
      await audit(sql, tenantId, context, 'widget.installation.revoked', id, null, { revoked: true });
      return { revoked: true };
    });
  }

  static async bootstrap(key: string, origin: string, bootstrapId: string, existingCredential?: string) {
    const { row: installation, normalizedOrigin } = await this.resolve(key, origin);
    const token = randomKey('wst_');
    const bootstrapHash = digest(`${installation.installation_id}:${bootstrapId}`);
    const existingHash = existingCredential && SESSION_PATTERN.test(existingCredential) ? digest(existingCredential) : null;
    const result = await withTenantContext(installation.tenant_id, async (sql: any) => {
      let [session] = await sql`SELECT * FROM widget_anonymous_sessions WHERE tenant_id=${installation.tenant_id} AND installation_id=${installation.installation_id} AND normalized_origin=${normalizedOrigin} AND revoked_at IS NULL AND absolute_expires_at>CURRENT_TIMESTAMP AND (bootstrap_id_hash=${bootstrapHash} OR credential_hash=${existingHash} OR (previous_credential_hash=${existingHash} AND previous_valid_until>CURRENT_TIMESTAMP)) FOR UPDATE`;
      if (!session) {
        const retention = new Date(Date.now() + 30 * 86400000);
        const [customer] = await sql`INSERT INTO conversation_customers (tenant_id,locale,retention_expires_at) VALUES (${installation.tenant_id},${safeConfig(installation.public_config).default_locale},${retention}) RETURNING id`;
        const identityHash = digest(`${installation.installation_id}:${bootstrapHash}`);
        const [identity] = await sql`INSERT INTO conversation_identities (tenant_id,customer_id,channel,external_lookup_hash,retention_expires_at) VALUES (${installation.tenant_id},${customer.id},'web',${identityHash},${retention}) RETURNING id`;
        [session] = await sql`INSERT INTO widget_anonymous_sessions (tenant_id,installation_id,customer_id,identity_id,normalized_origin,credential_hash,bootstrap_id_hash,idle_expires_at,absolute_expires_at,retention_expires_at)
          VALUES (${installation.tenant_id},${installation.installation_id},${customer.id},${identity.id},${normalizedOrigin},${digest(token)},${bootstrapHash},CURRENT_TIMESTAMP+INTERVAL '30 minutes',CURRENT_TIMESTAMP+INTERVAL '24 hours',${retention}) RETURNING *`;
      } else {
        [session] = await sql`UPDATE widget_anonymous_sessions SET previous_credential_hash=credential_hash,previous_valid_until=CURRENT_TIMESTAMP+INTERVAL '30 seconds',credential_hash=${digest(token)},rotated_at=CURRENT_TIMESTAMP,last_seen_at=CURRENT_TIMESTAMP,idle_expires_at=LEAST(absolute_expires_at,CURRENT_TIMESTAMP+INTERVAL '30 minutes') WHERE id=${session.id} RETURNING *`;
      }
      return session;
    });
    return { contract_version: WIDGET_CONTRACT_VERSION, session_token: token, expires_at: result.absolute_expires_at, idle_expires_at: result.idle_expires_at, transport: 'partitioned-cookie-with-session-storage-fallback' as const };
  }

  static async startConversation(session: { tenantId:string; customerId:string; identityId:string }, requestId:string, locale='en') {
    const existing:any[] = await withTenantContext(session.tenantId, (sql:any) => sql`SELECT * FROM conversations WHERE tenant_id=${session.tenantId} AND identity_id=${session.identityId} AND channel='web' AND lifecycle_status='open' AND deletion_requested_at IS NULL ORDER BY created_at DESC LIMIT 1`) as any;
    if (existing[0]) return { conversation: existing[0], created: false };
    return { conversation: await ConversationService.createWeb(session.tenantId, { customerId:session.customerId, identityId:session.identityId, locale }, requestId), created: true };
  }

  static async authorizeConversation(session: { tenantId:string; installationId:string; customerId:string; identityId:string; origin:string }, conversationId:string) {
    const rows:any[] = await withTenantContext(session.tenantId, (sql:any) => sql`SELECT id,locale FROM conversations WHERE tenant_id=${session.tenantId} AND id=${conversationId} AND channel='web' AND customer_id=${session.customerId} AND identity_id=${session.identityId} AND deletion_requested_at IS NULL`) as any;
    if (!rows[0]) throw new Error('Widget conversation is unavailable.');
    return rows[0];
  }

  /** Customer-safe lifecycle projection; internal IDs, staff data and diagnostics never leave the API. */
  static async customerStatus(session: { tenantId:string; customerId:string; identityId:string }, conversationId:string) {
    return withTenantContext(session.tenantId, async (sql:any) => {
      const [row] = await sql`SELECT c.lifecycle_status,c.handling_mode,c.takeover_state,
        EXISTS(SELECT 1 FROM conversation_assignments a WHERE a.tenant_id=c.tenant_id AND a.conversation_id=c.id AND a.status='accepted') AS assigned,
        EXISTS(SELECT 1 FROM handoff_requests h WHERE h.tenant_id=c.tenant_id AND h.conversation_id=c.id AND h.status IN ('requested','queued','assigned')) AS queued
        FROM conversations c WHERE c.tenant_id=${session.tenantId} AND c.id=${conversationId} AND c.customer_id=${session.customerId} AND c.identity_id=${session.identityId} AND c.channel='web' AND c.deletion_requested_at IS NULL`;
      if (!row) throw new Error('Widget conversation is unavailable.');
      if (row.lifecycle_status === 'resolved' || row.lifecycle_status === 'archived') return { state:'resolved', message:'This conversation is closed.', queue:'none', assigned_human:false, ai_responses_suppressed:true };
      if (row.handling_mode === 'human_takeover' || row.assigned) return { state:'human_active', message:'A team member is handling this conversation.', queue:'assigned', assigned_human:true, ai_responses_suppressed:true };
      if (row.queued || ['handoff_requested','queued','assigned'].includes(row.takeover_state)) return { state:'waiting_for_team', message:'Your message is waiting for the team.', queue:'queued', assigned_human:false, ai_responses_suppressed:false };
      return { state:'ai_active', message:'AI assistance is active.', queue:'none', assigned_human:false, ai_responses_suppressed:false };
    });
  }

  static async createRealtimeTicket(session: { tenantId:string; installationId:string; sessionId:string; origin:string }, conversationId:string) {
    const raw = randomKey('wst_');
    const expires = new Date(Date.now()+60_000);
    await withTenantContext(session.tenantId, async (sql:any) => {
      await sql`INSERT INTO widget_realtime_tickets (tenant_id,installation_id,session_id,conversation_id,ticket_hash,origin,expires_at) VALUES (${session.tenantId},${session.installationId},${session.sessionId},${conversationId},${digest(raw)},${session.origin},${expires})`;
    });
    return { contract_version:'widget-realtime-ticket-v1', ticket:raw, expires_at:expires.toISOString() };
  }

  static async recoverEvents(session: { tenantId:string }, conversationId:string, afterCursor=0) {
    return withTenantContext(session.tenantId, async (sql:any) => sql`SELECT cursor,event_id,event_type,entity_type,entity_id,conversation_id,entity_version,reason_code,status_code,occurred_at FROM realtime_outbox WHERE tenant_id=${session.tenantId} AND conversation_id=${conversationId} AND cursor>${Math.max(0,afterCursor)} AND published_at IS NOT NULL ORDER BY cursor ASC LIMIT 100`);
  }
}
