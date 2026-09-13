import { decryptSecret, encryptSecret } from '../../../security/secret-encryption.js';
import { getDbClient, withTenantContext } from '@ai-saas/shared';
import { EntitlementService } from '../../entitlements/entitlement.service.js';

export type WhatsAppConnectionInput = {
  business_account_id: string; phone_number_id: string; access_token: string;
  display_phone_number?: string | null; verified_name?: string | null; token_expires_at?: string | null;
};
export type AuditContext = { actorId: string; actorRole: string; ipAddress?: string; requestId?: string };

function projection(row: any) {
  return { id: row.id, provider: row.provider, business_account_id: row.business_account_id,
    phone_number_id: row.phone_number_id, display_phone_number: row.display_phone_number,
    verified_name: row.verified_name, token_expires_at: row.token_expires_at,
    status: row.status, webhook_verified_at: row.webhook_verified_at,
    last_error_code: row.last_error_code, created_at: row.created_at, updated_at: row.updated_at,
    has_access_token: Boolean(row.access_token_ciphertext) };
}

async function audit(sql: any, tenantId: string, ctx: AuditContext, action: string, targetId: string, state: unknown) {
  await sql`INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, target_type, target_id, new_state)
    VALUES (${tenantId}, 'tenant_user', ${ctx.actorId}, ${action}, 'whatsapp_connection', ${targetId}, ${sql.json(state)})`;
}

export class WhatsAppConnectionService {
  static async list(tenantId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const rows = await sql`SELECT * FROM tenant_whatsapp_connections WHERE tenant_id=${tenantId} ORDER BY created_at DESC`;
      return rows.map(projection);
    });
  }

  static async create(tenantId: string, input: WhatsAppConnectionInput, ctx: AuditContext) {
    await EntitlementService.requireFeature(tenantId, 'whatsapp');
    return withTenantContext(tenantId, async (sql: any) => {
      const existing = await sql`SELECT id, status FROM tenant_whatsapp_connections WHERE phone_number_id=${input.phone_number_id}`;
      if (existing.length) {
        if (existing[0].status === 'disconnected') {
          return this.update(tenantId, existing[0].id, { ...input, status: 'active' }, ctx);
        }
        const e: any = new Error('This WhatsApp phone number is already connected.');
        e.statusCode = 409;
        throw e;
      }
      const [row] = await sql`INSERT INTO tenant_whatsapp_connections
        (tenant_id,business_account_id,phone_number_id,display_phone_number,verified_name,access_token_ciphertext,token_expires_at,status,created_by,updated_by)
        VALUES (${tenantId},${input.business_account_id},${input.phone_number_id},${input.display_phone_number || null},${input.verified_name || null},${encryptSecret(input.access_token)},${input.token_expires_at ? new Date(input.token_expires_at) : null},'active',${ctx.actorId},${ctx.actorId}) RETURNING *`;
      const result = projection(row); await audit(sql, tenantId, ctx, 'whatsapp_connection.created', row.id, result); return result;
    });
  }

  static async update(tenantId: string, id: string, input: Partial<WhatsAppConnectionInput> & { status?: 'active'|'pending'|'disconnected'|'error' }, ctx: AuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [current] = await sql`SELECT * FROM tenant_whatsapp_connections WHERE tenant_id=${tenantId} AND id=${id} FOR UPDATE`;
      if (!current) { const e: any = new Error('WhatsApp connection was not found.'); e.statusCode = 404; throw e; }
      const ciphertext = input.access_token ? encryptSecret(input.access_token) : current.access_token_ciphertext;
      const [row] = await sql`UPDATE tenant_whatsapp_connections SET
        business_account_id=${input.business_account_id ?? current.business_account_id}, phone_number_id=${input.phone_number_id ?? current.phone_number_id},
        display_phone_number=${input.display_phone_number === undefined ? current.display_phone_number : input.display_phone_number},
        verified_name=${input.verified_name === undefined ? current.verified_name : input.verified_name}, access_token_ciphertext=${ciphertext},
        token_expires_at=${input.token_expires_at === undefined ? current.token_expires_at : input.token_expires_at ? new Date(input.token_expires_at) : null},
        status=${input.status ?? current.status}, updated_by=${ctx.actorId}, updated_at=CURRENT_TIMESTAMP
        WHERE tenant_id=${tenantId} AND id=${id} RETURNING *`;
      const result = projection(row); await audit(sql, tenantId, ctx, 'whatsapp_connection.updated', id, result); return result;
    });
  }

  static async disconnect(tenantId: string, id: string, ctx: AuditContext) {
    return this.update(tenantId, id, { status: 'disconnected' }, ctx);
  }

  static async routeByPhoneNumber(phoneNumberId: string) {
    const sql = getDbClient();
    const rows = await sql`SELECT * FROM resolve_whatsapp_connection(${phoneNumberId})`;
    if (rows.length !== 1 || rows[0].status !== 'active') return null;
    return { tenantId: rows[0].tenant_id as string, connectionId: rows[0].id as string };
  }

  static async tokenForConnection(tenantId: string, id: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT access_token_ciphertext FROM tenant_whatsapp_connections WHERE tenant_id=${tenantId} AND id=${id} AND status='active'`;
      return row ? decryptSecret(row.access_token_ciphertext) : null;
    });
  }
}
