import { decryptConversationValue } from '../../conversations/conversation.crypto.js';
import { decryptSecret } from '../../../security/secret-encryption.js';
import { getDbClient, withTenantContext } from '@ai-saas/shared';
import { env } from '../../../config/env.js';
import { diagnosticLog } from '../../../utils/diagnostic-log.js';

type Outcome = { kind: 'delivered'; providerId: string } | { kind: 'retry'; code: 'TEMPORARY_PROVIDER_FAILURE' | 'DELIVERY_TIMEOUT' } | { kind: 'failed'; code: 'PERMANENT_PROVIDER_FAILURE' | 'INVALID_DESTINATION' };
const GRAPH_VERSION = env.WHATSAPP_GRAPH_VERSION;
const redactError = (status: number) => status === 401 || status === 403 ? 'PERMANENT_PROVIDER_FAILURE' : status === 400 ? 'INVALID_DESTINATION' : 'TEMPORARY_PROVIDER_FAILURE';

export class WhatsAppOutboundService {
  static async deliverHuman(request: { tenantId: string; conversationId: string; messageId: string }) {
    try {
      const rows: any[] = await withTenantContext(request.tenantId, (sql: any) => sql`SELECT c.whatsapp_recipient_ciphertext,c.whatsapp_connection_id,m.content,m.encryption_version,co.phone_number_id,co.access_token_ciphertext FROM conversations c JOIN messages m ON m.tenant_id=c.tenant_id AND m.id=${request.messageId} JOIN tenant_whatsapp_connections co ON co.tenant_id=c.tenant_id AND co.id=c.whatsapp_connection_id WHERE c.tenant_id=${request.tenantId} AND c.id=${request.conversationId} AND co.status='active'`);
      const row = rows[0];
      if (!row) return { kind: 'failed' as const, code: 'INVALID_DESTINATION' as const };
      const token = decryptSecret(row.access_token_ciphertext);
      const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${row.phone_number_id}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: decryptConversationValue(row.whatsapp_recipient_ciphertext, 1), type: 'text', text: { preview_url: false, body: decryptConversationValue(row.content, Number(row.encryption_version)).slice(0, 4096) } }), signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return response.status >= 500 || response.status === 429 ? { kind: 'retry' as const, code: 'TEMPORARY_PROVIDER_FAILURE' as const } : { kind: 'failed' as const, code: redactError(response.status) as 'PERMANENT_PROVIDER_FAILURE' | 'INVALID_DESTINATION' };
      const body = await response.json() as any;
      return typeof body?.messages?.[0]?.id === 'string' ? { kind: 'delivered' as const, providerMessageId: body.messages[0].id } : { kind: 'retry' as const, code: 'TEMPORARY_PROVIDER_FAILURE' as const };
    } catch (error: any) { return { kind: 'retry' as const, code: error?.name === 'TimeoutError' ? 'DELIVERY_TIMEOUT' as const : 'TEMPORARY_PROVIDER_FAILURE' as const }; }
  }
  static async deliver(tenantId: string, deliveryId: string): Promise<Outcome | null> {
    const claimed = await withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`UPDATE whatsapp_outbound_deliveries SET state='processing',processing_started_at=CURRENT_TIMESTAMP,attempt_count=attempt_count+1,next_attempt_at=CURRENT_TIMESTAMP + INTERVAL '5 minutes',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${deliveryId} AND (state IN ('pending','retry_scheduled') OR (state='processing' AND processing_started_at<CURRENT_TIMESTAMP-INTERVAL '5 minutes')) AND attempt_count<5 RETURNING *`;
      return row || null;
    });
    if (!claimed) return null;
    let outcome: Outcome;
    try {
      const connectionRows: any[] = await withTenantContext(tenantId, (sql: any) => sql`SELECT phone_number_id,access_token_ciphertext FROM tenant_whatsapp_connections WHERE tenant_id=${tenantId} AND id=${claimed.connection_id} AND status='active'`);
      const connection = connectionRows[0];
      if (!connection) outcome = { kind: 'failed', code: 'PERMANENT_PROVIDER_FAILURE' };
      else {
        const token = decryptSecret(connection.access_token_ciphertext);
        const recipient = decryptConversationValue(claimed.recipient_ciphertext, 1);
        let payload: any;
        if (claimed.delivery_type === 'image' && claimed.media_url) {
          payload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipient,
            type: 'image',
            image: {
              link: claimed.media_url,
              ...(claimed.media_caption ? { caption: claimed.media_caption.slice(0, 1024) } : {})
            }
          };
        } else {
          const content = claimed.content_ciphertext ? decryptConversationValue(claimed.content_ciphertext, 1) : (claimed.media_caption || '');
          payload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipient,
            type: 'text',
            text: { preview_url: false, body: content.slice(0, 4096) }
          };
        }
        const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${connection.phone_number_id}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15_000) });
        if (!response.ok) {
          let errBody: any = null;
          try { errBody = await response.json(); } catch {}
          const fbErrorCode = errBody?.error?.code;
          const fbErrorSubcode = errBody?.error?.error_subcode;
          const isMediaError = claimed.delivery_type === 'image' && (response.status === 400 || fbErrorCode === 131053 || fbErrorSubcode === 131053);
          if (isMediaError) {
            outcome = { kind: 'failed', code: 'PERMANENT_PROVIDER_FAILURE' };
          } else if (response.status >= 500 || response.status === 429) {
            outcome = { kind: 'retry', code: 'TEMPORARY_PROVIDER_FAILURE' };
          } else {
            outcome = { kind: 'failed', code: redactError(response.status) as 'PERMANENT_PROVIDER_FAILURE' | 'INVALID_DESTINATION' };
          }
        } else {
          const body = await response.json() as any;
          const providerId = typeof body?.messages?.[0]?.id === 'string' ? body.messages[0].id : null;
          outcome = providerId ? { kind: 'delivered', providerId } : { kind: 'retry', code: 'TEMPORARY_PROVIDER_FAILURE' };
        }
      }
    } catch (error: any) { outcome = error?.name === 'TimeoutError' ? { kind: 'retry', code: 'DELIVERY_TIMEOUT' } : { kind: 'retry', code: 'TEMPORARY_PROVIDER_FAILURE' }; }
    await withTenantContext(tenantId, async (sql: any) => {
      const terminal = outcome.kind === 'failed' || Number(claimed.attempt_count) >= 5;
      await sql`UPDATE whatsapp_outbound_deliveries SET state=${outcome.kind === 'delivered' ? 'delivered' : terminal ? 'permanently_failed' : 'retry_scheduled'},provider_message_id=${outcome.kind === 'delivered' ? outcome.providerId : null},safe_error_code=${outcome.kind === 'delivered' ? null : outcome.code},delivered_at=${outcome.kind === 'delivered' ? new Date() : null},failed_at=${outcome.kind !== 'delivered' && terminal ? new Date() : null},processing_started_at=NULL,next_attempt_at=${outcome.kind === 'delivered' || terminal ? null : new Date(Date.now() + Math.min(300, 2 ** Number(claimed.attempt_count)) * 1000)},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${deliveryId} AND state='processing'`;
    });
    return outcome;
  }

  static async processDue(batch = 25) {
    const sql = getDbClient();
    const rows = await sql`SELECT tenant_id FROM claim_whatsapp_outbound_tenants(${Math.min(Math.max(batch, 1), 100)})` as any[];
    let processed = 0;
    for (const tenant of rows) {
      const deliveries = await withTenantContext(tenant.tenant_id, (tx: any) => tx`SELECT id FROM whatsapp_outbound_deliveries WHERE tenant_id=${tenant.tenant_id} AND state IN ('pending','retry_scheduled') AND next_attempt_at<=CURRENT_TIMESTAMP ORDER BY next_attempt_at,step_order ASC,id LIMIT ${Math.min(Math.max(batch, 1), 100)}`) as any[];
      for (const row of deliveries) { await this.deliver(tenant.tenant_id, row.id); processed++; }
    }
    return processed;
  }

  static async reconcileStatus(phoneNumberId: string, providerMessageId: string, status: string, errorCode?: string) {
    const sql = getDbClient();
    const mapped = status === 'delivered' || status === 'read' ? 'delivered' : status === 'failed' ? 'permanently_failed' : null;
    if (!mapped) return false;
    const rows = await sql`SELECT tenant_id,id FROM resolve_whatsapp_connection(${phoneNumberId}) LIMIT 1`;
    if (!rows.length) return false;
    await withTenantContext(rows[0].tenant_id, (tx: any) => tx`UPDATE whatsapp_outbound_deliveries SET state=${mapped},safe_error_code=${mapped === 'permanently_failed' ? (errorCode || 'PERMANENT_PROVIDER_FAILURE') : null},delivered_at=${mapped === 'delivered' ? new Date() : null},failed_at=${mapped === 'permanently_failed' ? new Date() : null},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${rows[0].tenant_id} AND provider_message_id=${providerMessageId}`);
    return true;
  }

  /**
   * Dispatches a real-time typing indicator ("typing...") and marks the customer's incoming message as read.
   * Runs non-blocking to give the customer immediate conversational feedback while the AI generates.
   */
  static async sendTypingIndicator(tenantId: string, connectionId: string, messageId: string): Promise<boolean> {
    try {
      const connectionRows: any[] = await withTenantContext(tenantId, (sql: any) =>
        sql`SELECT phone_number_id, access_token_ciphertext FROM tenant_whatsapp_connections WHERE tenant_id=${tenantId} AND id=${connectionId} AND status='active'`
      );
      const connection = connectionRows[0];
      if (!connection) return false;

      const token = decryptSecret(connection.access_token_ciphertext);

      const payload = {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
        typing_indicator: {
          type: 'text',
        },
      };

      const response = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${connection.phone_number_id}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(3_000),
        }
      );

      const resBody = await response.text();
      diagnosticLog('whatsapp_typing_indicator_result', {
        status: response.status,
        ok: response.ok,
        messageId,
        body: resBody.slice(0, 300),
      });

      if (response.ok) {
        return true;
      }

      // Fallback: If typing_indicator isn't accepted on specific API versions, fallback to standard mark-as-read
      if (response.status === 400) {
        const fallbackResponse = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${connection.phone_number_id}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              status: 'read',
              message_id: messageId,
            }),
            signal: AbortSignal.timeout(3_000),
          }
        );
        const fallbackBody = await fallbackResponse.text();
        diagnosticLog('whatsapp_typing_indicator_fallback_result', {
          status: fallbackResponse.status,
          ok: fallbackResponse.ok,
          messageId,
          body: fallbackBody.slice(0, 300),
        });
        return fallbackResponse.ok;
      }

      return false;
    } catch (err: any) {
      diagnosticLog('whatsapp_typing_indicator_failed', {
        messageId,
        error: err?.message || 'unknown_error',
      });
      return false;
    }
  }
}
