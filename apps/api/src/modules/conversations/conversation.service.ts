import crypto from 'node:crypto';
import {
  withTenantContext, type GroundedResponse, type GroundedEvidenceReference,
  type ProductCard,
} from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { createGenerationProvider } from '../generation/generation.provider.js';
import type { GenerationProvider } from '../generation/generation.types.js';
import { executePreparedResponse } from '../generation/generation.service.js';
import { RetrievalService } from '../retrieval/retrieval.service.js';
import { TenantService } from '../tenant/tenant.service.js';
import { UsageService } from '../usage/usage.service.js';
import { ConversationCache } from './conversation.cache.js';
import { ConversationContextService } from './conversation.context.js';
import { decryptConversationValue, encryptConversationValue } from './conversation.crypto.js';
import { AgentOrchestrator } from '../assistant/agent-orchestrator.js';
import { shadowAgentRunner } from '../assistant/runtime/shadow-agent-runner.js';
import { ConversionEventService } from '../assistant/conversion-event.service.js';
import type { IntentClassificationProvider } from '../assistant/intent-router.js';
import { diagnosticError, diagnosticLog } from '../../utils/diagnostic-log.js';

export class ConversationError extends Error {
  constructor(public readonly code: string, public readonly statusCode: number) { super(code); }
}

type Actor = { userId: string; role: string; requestId: string };
type AcceptedTurn = { duplicate: boolean; customerMessageId: string; sequence: number; retentionExpiresAt: Date; status: string };
type ConversationSendOptions = { provider?: GenerationProvider; prepare?: typeof RetrievalService.prepare; classifier?: IntentClassificationProvider };

function date(value: unknown) { return new Date(String(value)).toISOString(); }
function textTitle(content: string) { return content.replace(/[\r\n]+/g, ' ').slice(0, 80); }

async function addEvent(sql: any, tenantId: string, conversationId: string, eventType: string, actor: Actor | null,
  operationId: string | null, fromState: string | null, toState: string | null, retentionExpiresAt: Date, metadata: Record<string, unknown> = {}) {
  await sql`INSERT INTO conversation_events (tenant_id, conversation_id, operation_id, event_type, from_state, to_state,
    actor_user_id, safe_metadata, retention_expires_at) VALUES (${tenantId},${conversationId},${operationId},${eventType},${fromState},${toState},
    ${actor?.userId || null},${sql.json(metadata)},${retentionExpiresAt})`;
}

function mapConversation(row: any) {
  return { id: row.id, channel: row.channel, locale: row.locale, title: row.title || 'Untitled conversation',
    lifecycle_status: row.lifecycle_status, handling_mode: row.handling_mode, generation_status: row.generation_status,
    active_operation_id: row.active_operation_id, last_message_at: row.last_message_at ? date(row.last_message_at) : null,
    created_at: date(row.created_at), updated_at: date(row.updated_at), retention_expires_at: date(row.retention_expires_at),
    deletion_requested_at: row.deletion_requested_at ? date(row.deletion_requested_at) : null };
}

export class ConversationService {
  static async createWeb(tenantId: string, session: { customerId: string; identityId: string; locale: string }, requestId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const retention = new Date(Date.now() + env.CONVERSATION_RETENTION_DAYS * 86_400_000);
      const [row] = await sql`INSERT INTO conversations (tenant_id,channel,customer_identifier,customer_name,customer_id,identity_id,
        lifecycle_status,handling_mode,status,locale,title,retention_expires_at)
        VALUES (${tenantId},'web',${session.identityId},NULL,${session.customerId},${session.identityId},'open','bot_active','bot_active',${session.locale},NULL,${retention}) RETURNING *`;
      await addEvent(sql, tenantId, row.id, 'conversation_created', null, null, null, 'open', retention, { channel: 'web', request_id: requestId.slice(0,100) });
      return mapConversation(row);
    });
  }

  static async createWhatsApp(tenantId: string, connectionId: string, customerNumber: string, displayName: string | null, locale: string, requestId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const retention = new Date(Date.now() + env.CONVERSATION_RETENTION_DAYS * 86_400_000);
      const hash = crypto.createHmac('sha256', process.env.JWT_SECRET || 'whatsapp-identity').update(customerNumber).digest('hex');
      const [existing] = await sql`SELECT i.id AS identity_id, i.customer_id FROM conversation_identities i WHERE i.tenant_id=${tenantId} AND i.channel='whatsapp' AND i.external_lookup_hash=${hash}`;
      let identity = existing;
      if (!identity) {
        const [customer] = await sql`INSERT INTO conversation_customers (tenant_id,display_name,locale,retention_expires_at) VALUES (${tenantId},${displayName},${locale},${retention}) RETURNING id`;
        [identity] = await sql`INSERT INTO conversation_identities (tenant_id,customer_id,channel,external_lookup_hash,retention_expires_at) VALUES (${tenantId},${customer.id},'whatsapp',${hash},${retention}) RETURNING id AS identity_id,customer_id`;
      } else {
        await sql`UPDATE conversation_customers SET display_name=COALESCE(${displayName},display_name),locale=${locale},retention_expires_at=${retention},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${identity.customer_id}`;
      }
      const [open] = await sql`SELECT * FROM conversations WHERE tenant_id=${tenantId} AND channel='whatsapp' AND identity_id=${identity.identity_id} AND lifecycle_status='open' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`;
      if (open) return mapConversation(open);
      const [row] = await sql`INSERT INTO conversations (tenant_id,channel,customer_identifier,customer_name,customer_id,identity_id,whatsapp_connection_id,whatsapp_recipient_ciphertext,lifecycle_status,handling_mode,status,locale,retention_expires_at) VALUES (${tenantId},'whatsapp','redacted',${displayName},${identity.customer_id},${identity.identity_id},${connectionId},${encryptConversationValue(customerNumber)},'open','bot_active','bot_active',${locale},${retention}) RETURNING *`;
      await addEvent(sql,tenantId,row.id,'conversation_created',null,null,null,'open',retention,{channel:'whatsapp',request_id:requestId.slice(0,100)});
      return mapConversation(row);
    });
  }

  static async customerMessages(tenantId: string, conversationId: string, input: { before_sequence?: number; limit: number }) {
    const result = await this.messages(tenantId, conversationId, input);
    return { messages: result.messages.filter((m: any) => ['customer','assistant','human'].includes(m.role)).map((m: any) => ({
      id:m.id, conversation_id:m.conversation_id, sequence_number:m.sequence_number, role:m.role, content:m.content,
      status:m.status, response_state:m.response_state, product_cards:m.product_cards || [], fallback:m.fallback, created_at:m.created_at,
      citations:(m.citations || []).map((citation:any) => ({ reference_id:citation.reference_id, label:citation.label, source_title:citation.source_title, page:citation.page })),
    })), next_before_sequence: result.next_before_sequence };
  }
  static async ensurePlaygroundIdentity(tenantId: string, actor: Actor, locale: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      await sql`SELECT id FROM users WHERE id=${actor.userId} FOR UPDATE`;
      const [existing] = await sql`
        SELECT i.id AS identity_id, i.customer_id FROM conversation_identities i
        WHERE i.channel='playground' AND i.tenant_user_id=${actor.userId}
      `;
      const retention = new Date(Date.now() + env.CONVERSATION_RETENTION_DAYS * 86_400_000);
      if (existing) {
        await sql`UPDATE conversation_identities SET retention_expires_at=${retention} WHERE id=${existing.identity_id}`;
        await sql`UPDATE conversation_customers SET retention_expires_at=${retention}, locale=${locale}, updated_at=CURRENT_TIMESTAMP WHERE id=${existing.customer_id}`;
        return existing;
      }
      const [user] = await sql`SELECT full_name FROM users WHERE id=${actor.userId}`;
      const [customer] = await sql`INSERT INTO conversation_customers (tenant_id,display_name,locale,retention_expires_at)
        VALUES (${tenantId},${user?.full_name || null},${locale},${retention}) RETURNING id`;
      const [identity] = await sql`INSERT INTO conversation_identities (tenant_id,customer_id,channel,tenant_user_id,retention_expires_at)
        VALUES (${tenantId},${customer.id},'playground',${actor.userId},${retention}) RETURNING id`;
      return { identity_id: identity.id, customer_id: customer.id };
    });
  }

  static async create(tenantId: string, actor: Actor, input: { channel: 'playground'; locale: string; title?: string }, resetFrom?: string) {
    const identity = await this.ensurePlaygroundIdentity(tenantId, actor, input.locale);
    return withTenantContext(tenantId, async (sql: any) => {
      const retention = new Date(Date.now() + env.CONVERSATION_RETENTION_DAYS * 86_400_000);
      const [row] = await sql`
        INSERT INTO conversations (tenant_id,channel,customer_identifier,customer_name,customer_id,identity_id,created_by_user_id,
          lifecycle_status,handling_mode,status,locale,title,retention_expires_at,reset_from_conversation_id)
        VALUES (${tenantId},'playground',${actor.userId},NULL,${identity.customer_id},${identity.identity_id},${actor.userId},
          'open','bot_active','bot_active',${input.locale},${input.title || null},${retention},${resetFrom || null}) RETURNING *
      `;
      await addEvent(sql, tenantId, row.id, resetFrom ? 'conversation_reset_created' : 'conversation_created', actor, null, null, 'open', retention,
        { channel: 'playground', reset_from_conversation_id: resetFrom || null, request_id: actor.requestId.slice(0, 100) });
      return mapConversation(row);
    });
  }

  static async list(tenantId: string, input: { cursor?: string; limit: number; lifecycle?: string }) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [cursor] = input.cursor ? await sql`SELECT created_at,id FROM conversations WHERE id=${input.cursor}` : [];
      const rows = await sql`
        SELECT c.* FROM conversations c
        WHERE c.channel='playground' AND c.deletion_requested_at IS NULL
          AND (${input.lifecycle || null}::text IS NULL OR c.lifecycle_status=${input.lifecycle || null})
          AND (${cursor?.id || null}::uuid IS NULL OR c.created_at < ${cursor?.created_at || null}
            OR (c.created_at = ${cursor?.created_at || null} AND c.id < ${cursor?.id || null}))
        ORDER BY c.created_at DESC,c.id DESC LIMIT ${input.limit + 1}
      `;
      return { conversations: rows.slice(0, input.limit).map(mapConversation), next_cursor: rows.length > input.limit ? rows[input.limit - 1].id : null };
    });
  }

  static async get(tenantId: string, conversationId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT * FROM conversations WHERE id=${conversationId} AND deletion_requested_at IS NULL`;
      if (!row) throw new ConversationError('CONVERSATION_NOT_FOUND', 404);
      return mapConversation(row);
    });
  }

  static async messages(tenantId: string, conversationId: string, input: { before_sequence?: number; limit: number }) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [conversation] = await sql`SELECT id FROM conversations WHERE id=${conversationId} AND deletion_requested_at IS NULL`;
      if (!conversation) throw new ConversationError('CONVERSATION_NOT_FOUND', 404);
      const rows = await sql`
        SELECT * FROM messages WHERE conversation_id=${conversationId}
          AND (${input.before_sequence || null}::bigint IS NULL OR sequence_number < ${input.before_sequence || null})
        ORDER BY sequence_number DESC LIMIT ${input.limit + 1}
      `;
      const visible = rows.slice(0, input.limit).reverse();
      const ids = visible.map((row: any) => row.id);
      const ledgerIds = visible.map((row: any) => row.usage_request_ledger_id).filter(Boolean);
      const citations = ids.length ? await sql`SELECT * FROM message_citations WHERE message_id=ANY(${ids}::uuid[]) ORDER BY reference_id` : [];
      const costs = ledgerIds.length ? await sql`
        SELECT request_ledger_id,COALESCE(SUM(provider_cost_usd),0)::text AS provider_cost_usd,
          CASE WHEN BOOL_OR(cost_calculation_status='actual') THEN 'actual' WHEN BOOL_OR(cost_calculation_status='estimated') THEN 'estimated'
            WHEN BOOL_OR(cost_calculation_status='unavailable') THEN 'unavailable' ELSE 'not_applicable' END AS cost_status
        FROM usage_logs WHERE request_ledger_id=ANY(${ledgerIds}::uuid[]) GROUP BY request_ledger_id
      ` : [];
      const costMap = new Map<string, any>(costs.map((row: any) => [row.request_ledger_id, row]));
      return { messages: visible.map((row: any) => ({
        id: row.id, conversation_id: row.conversation_id, sequence_number: Number(row.sequence_number), role: row.role,
        content: decryptConversationValue(row.content, Number(row.encryption_version)), operation_id: row.operation_id,
        status: row.message_status, response_state: row.response_state, product_cards: row.product_cards || [], fallback: row.fallback,
        citations: citations.filter((citation: any) => citation.message_id === row.id).map((citation: any) => ({ reference_id: citation.reference_id,
          knowledge_item_id: citation.knowledge_item_id, revision_id: citation.revision_id, chunk_id: citation.chunk_id,
          label: citation.label, source_title: citation.source_title, page: citation.page })),
        usage: { provider: row.provider, model: row.model, prompt_tokens: row.prompt_tokens, completion_tokens: row.completion_tokens,
          total_tokens: row.total_tokens, provider_cost_usd: costMap.get(row.usage_request_ledger_id)?.provider_cost_usd || null,
          cost_status: costMap.get(row.usage_request_ledger_id)?.cost_status || row.cost_calculation_status },
        safe_diagnostics: row.safe_diagnostics || {}, created_at: date(row.created_at),
      })), next_before_sequence: rows.length > input.limit ? Number(rows[input.limit - 1].sequence_number) : null };
    });
  }

  /** Persist an inbound WhatsApp media message without triggering text generation.
   * The media worker will process the attachment asynchronously. */
  static async recordMediaMessage(tenantId: string, conversationId: string, actor: Actor, operationId: string, content: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [conversation] = await sql`SELECT * FROM conversations WHERE tenant_id=${tenantId} AND id=${conversationId} AND deletion_requested_at IS NULL FOR UPDATE`;
      if (!conversation) throw new ConversationError('CONVERSATION_NOT_FOUND', 404);
      const [existing] = await sql`SELECT id FROM messages WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} AND operation_id=${operationId} AND role='customer'`;
      if (existing) return existing.id as string;
      const sequence = Number(conversation.next_sequence);
      const [message] = await sql`INSERT INTO messages (tenant_id,conversation_id,sender_type,content,sequence_number,role,operation_id,message_status,encryption_version,retention_expires_at)
        VALUES (${tenantId},${conversationId},'customer',${encryptConversationValue(content.slice(0, 4000))},${sequence},'customer',${operationId},'completed',1,${conversation.retention_expires_at}) RETURNING id`;
      await sql`UPDATE conversations SET next_sequence=next_sequence+1,last_message_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${conversationId}`;
      await addEvent(sql,tenantId,conversationId,'media_message_received',actor,operationId,conversation.handling_mode,conversation.handling_mode,new Date(conversation.retention_expires_at),{ sequence_number: sequence });
      return message.id as string;
    });
  }

  /** Persist an assistant-facing system message (e.g. automated payment slip verification)
   * without treating the text as a customer prompt or invoking AI generation. */
  static async recordAssistantMessage(tenantId: string, conversationId: string, actor: Actor, operationId: string, content: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [conversation] = await sql`SELECT * FROM conversations WHERE tenant_id=${tenantId} AND id=${conversationId} AND deletion_requested_at IS NULL FOR UPDATE`;
      if (!conversation) throw new ConversationError('CONVERSATION_NOT_FOUND', 404);
      const [existing] = await sql`SELECT id FROM messages WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} AND operation_id=${operationId} AND role='assistant'`;
      if (existing) return { duplicate: true, messageId: existing.id as string };
      const sequence = Number(conversation.next_sequence);
      const safeContent = content.slice(0, 4000);
      const retention = new Date(conversation.retention_expires_at);
      const [message] = await sql`INSERT INTO messages (tenant_id,conversation_id,sender_type,content,sequence_number,role,operation_id,message_status,encryption_version,provider,model,safe_diagnostics,retention_expires_at)
        VALUES (${tenantId},${conversationId},'assistant',${encryptConversationValue(safeContent)},${sequence},'assistant',${operationId},'completed',1,'system',NULL,${sql.json({ system_reply: true })},${retention}) RETURNING id`;
      if (conversation.channel === 'whatsapp' && conversation.whatsapp_connection_id && conversation.whatsapp_recipient_ciphertext) {
        await sql`INSERT INTO whatsapp_outbound_deliveries (tenant_id,connection_id,conversation_id,message_id,recipient_ciphertext,content_ciphertext,delivery_type,step_order,next_attempt_at,retention_expires_at)
          VALUES (${tenantId},${conversation.whatsapp_connection_id},${conversationId},${message.id},${conversation.whatsapp_recipient_ciphertext},${encryptConversationValue(safeContent)},'text',1,CURRENT_TIMESTAMP,${retention})`;
      }
      await sql`UPDATE conversations SET next_sequence=next_sequence+1,last_message_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${conversationId}`;
      await addEvent(sql,tenantId,conversationId,'assistant_system_message',actor,operationId,conversation.handling_mode,conversation.handling_mode,retention,{ sequence_number: sequence });
      return { duplicate: false, messageId: message.id as string };
    });
  }

  private static async accept(tenantId: string, conversationId: string, actor: Actor, operationId: string, content: string): Promise<AcceptedTurn> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [conversation] = await sql`SELECT * FROM conversations WHERE id=${conversationId} FOR UPDATE`;
      if (!conversation || conversation.deletion_requested_at) throw new ConversationError('CONVERSATION_NOT_FOUND', 404);
      if (!['playground','web','whatsapp'].includes(conversation.channel)) throw new ConversationError('CHANNEL_NOT_AVAILABLE', 409);
      const [existing] = await sql`SELECT id,conversation_id,sequence_number,message_status FROM messages WHERE operation_id=${operationId} AND role='customer'`;
      if (existing) {
        if (existing.conversation_id && existing.conversation_id !== conversationId) throw new ConversationError('DUPLICATE_OPERATION', 409);
        return { duplicate: true, customerMessageId: existing.id, sequence: Number(existing.sequence_number), retentionExpiresAt: new Date(conversation.retention_expires_at), status: existing.message_status };
      }
      if (conversation.lifecycle_status !== 'open') throw new ConversationError('CONVERSATION_NOT_OPEN', 409);
      if (conversation.handling_mode === 'human_takeover') {
        const sequence = Number(conversation.next_sequence);
        const [message] = await sql`INSERT INTO messages (tenant_id,conversation_id,sender_type,content,sequence_number,role,operation_id,message_status,encryption_version,retention_expires_at)
          VALUES (${tenantId},${conversationId},'customer',${encryptConversationValue(content)},${sequence},'customer',${operationId},'completed',1,${conversation.retention_expires_at}) RETURNING id`;
        await sql`UPDATE conversations SET next_sequence=next_sequence+1,last_message_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
        await addEvent(sql,tenantId,conversationId,'customer_message_suppressed',actor,operationId,'human_takeover','human_takeover',new Date(conversation.retention_expires_at),{ reason:'HUMAN_TAKEOVER_ACTIVE' });
        return { duplicate: false, customerMessageId: message.id, sequence, retentionExpiresAt: new Date(conversation.retention_expires_at), status: 'completed' };
      }
      const staleBefore = Date.now() - env.CONVERSATION_GENERATION_STALE_SECONDS * 1000;
      if (conversation.active_operation_id && new Date(conversation.active_generation_started_at).getTime() > staleBefore) throw new ConversationError('GENERATION_IN_PROGRESS', 409);
      if (conversation.active_operation_id) await addEvent(sql,tenantId,conversationId,'generation_stale_recovered',actor,conversation.active_operation_id,conversation.generation_status,'failed',new Date(conversation.retention_expires_at),{});
      const sequence = Number(conversation.next_sequence);
      const [message] = await sql`INSERT INTO messages (tenant_id,conversation_id,sender_type,content,sequence_number,role,operation_id,message_status,encryption_version,retention_expires_at)
        VALUES (${tenantId},${conversationId},'customer',${encryptConversationValue(content)},${sequence},'customer',${operationId},'accepted',1,${conversation.retention_expires_at}) RETURNING id`;
      await sql`UPDATE conversations SET next_sequence=next_sequence+1,active_operation_id=${operationId},active_generation_started_at=CURRENT_TIMESTAMP,
        generation_status='accepted',last_message_at=CURRENT_TIMESTAMP,title=COALESCE(title,${textTitle(content)}),updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
      await addEvent(sql,tenantId,conversationId,'message_accepted',actor,operationId,null,'accepted',new Date(conversation.retention_expires_at),{ sequence_number: sequence });
      return { duplicate:false,customerMessageId:message.id,sequence,retentionExpiresAt:new Date(conversation.retention_expires_at),status:'accepted' };
    });
  }

  private static async progress(tenantId: string, conversationId: string, operationId: string, state: string, retention: Date) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT generation_status,active_operation_id,handling_mode FROM conversations WHERE id=${conversationId} FOR UPDATE`;
      if (!row || row.active_operation_id !== operationId) throw new ConversationError('GENERATION_OWNERSHIP_LOST', 409);
      if(row.handling_mode==='human_takeover'){
        await sql`UPDATE conversations SET active_operation_id=NULL,active_generation_started_at=NULL,generation_status='completed',updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
        await sql`UPDATE messages SET message_status='completed',safe_diagnostics=${sql.json({status:'suppressed',reason:'HUMAN_TAKEOVER_ACTIVE'})} WHERE conversation_id=${conversationId} AND operation_id=${operationId} AND role='customer'`;
        await addEvent(sql,tenantId,conversationId,'generation_suppressed',null,operationId,row.generation_status,'completed',retention,{reason:'HUMAN_TAKEOVER_ACTIVE',provider_called:false});
        return false;
      }
      await sql`UPDATE conversations SET generation_status=${state},updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
      await addEvent(sql,tenantId,conversationId,`generation_${state}`,null,operationId,row.generation_status,state,retention,{});
      return true;
    });
  }

  static async send(tenantId: string, conversationId: string, actor: Actor, input: { operation_id: string; content: string }, options?: ConversationSendOptions) {
    const accepted = await this.accept(tenantId, conversationId, actor, input.operation_id, input.content);
    diagnosticLog('conversation_turn_accepted',{tenant_id:tenantId,conversation_id:conversationId,operation_id:input.operation_id,request_id:actor.requestId,duplicate:accepted.duplicate,status:accepted.status});
    if (accepted.duplicate || accepted.status === 'completed') return { duplicate: accepted.duplicate, conversation: await this.get(tenantId, conversationId), ...(await this.messages(tenantId,conversationId,{limit:10})) };
    await ConversationCache.invalidate(tenantId, conversationId);
    await ConversationCache.assistLock(tenantId, conversationId, input.operation_id);
    let reservation: Awaited<ReturnType<typeof UsageService.reserveOrResume>> | null = null;
    try {
      const mayGenerate=await this.progress(tenantId,conversationId,input.operation_id,'generating',accepted.retentionExpiresAt);
      if(!mayGenerate){await ConversationCache.invalidate(tenantId,conversationId);return {duplicate:false,suppressed:true,customer_status:{state:'waiting_for_team',message:'Your message is waiting for the team.',ai_responses_suppressed:true},conversation:await this.get(tenantId,conversationId),...(await this.messages(tenantId,conversationId,{limit:10}))};}
      reservation = await UsageService.reserveOrResume(tenantId,input.operation_id,actor.requestId);
      const context = await ConversationContextService.build(tenantId,conversationId,accepted.sequence);
      const { cache_status: cacheStatus, ...modelContext } = context;
      const tenant = await TenantService.getTenant(tenantId);
      const conversation=await this.get(tenantId,conversationId);
      const orchestrated=await AgentOrchestrator.run({tenantId,conversationId,operationId:input.operation_id,message:input.content,locale:conversation.locale,channel:conversation.channel,role:actor.role,
         requestId:actor.requestId,brandName:tenant.name,conversationContext:modelContext,retention:accepted.retentionExpiresAt},{generationProvider:options?.provider,prepare:options?.prepare,classifier:options?.classifier});
       // Shadowing is sampled and fully detached from the customer response.
       // It must never delay, mutate, or fail the authoritative turn.
       void shadowAgentRunner.run({tenantId,conversationId,operationId:input.operation_id,requestId:actor.requestId,message:input.content,locale:conversation.locale,conversationContext:modelContext,retention:accepted.retentionExpiresAt,production:{intent:orchestrated.turn.intent,confidence:orchestrated.turn.confidence,kind:orchestrated.turn.kind,next_action:orchestrated.turn.next_action}}).catch(()=>undefined);
      diagnosticLog('conversation_orchestration_completed',{tenant_id:tenantId,conversation_id:conversationId,operation_id:input.operation_id,request_id:actor.requestId,turn_kind:orchestrated.turn.kind,intent:orchestrated.turn.intent,confidence:orchestrated.turn.confidence,generation_status:orchestrated.generation.status,generation_provider:orchestrated.generation.provider,generation_reason:orchestrated.generation.reason||null,attempts:orchestrated.attempts.length,evidence_references:orchestrated.references.length});
      await this.finalize(tenantId,conversationId,actor,input.operation_id,accepted.customerMessageId,accepted.retentionExpiresAt,orchestrated,reservation.ledgerId,cacheStatus);
      await UsageService.complete(tenantId,reservation,orchestrated.generation,orchestrated.attempts);
      await ConversationContextService.rollup(tenantId,conversationId,accepted.retentionExpiresAt);
      await ConversationCache.invalidate(tenantId,conversationId);
      return { duplicate:false,conversation:await this.get(tenantId,conversationId),...(await this.messages(tenantId,conversationId,{limit:10})) };
    } catch (error) {
      diagnosticLog('conversation_turn_failed',{tenant_id:tenantId,conversation_id:conversationId,operation_id:input.operation_id,request_id:actor.requestId,...diagnosticError(error) } as any);
      if (reservation) await UsageService.fail(tenantId,reservation,'CONVERSATION_TURN_FAILED').catch(()=>undefined);
      await withTenantContext(tenantId,async(sql:any)=>{
        const [row]=await sql`SELECT active_operation_id,generation_status,retention_expires_at FROM conversations WHERE id=${conversationId} FOR UPDATE`;
        if(row?.active_operation_id===input.operation_id){
          await sql`UPDATE conversations SET active_operation_id=NULL,active_generation_started_at=NULL,generation_status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
          await sql`UPDATE messages SET message_status='failed',safe_diagnostics=${sql.json({ status:'failed', code:'TURN_PROCESSING_FAILED', retryable:true })} WHERE id=${accepted.customerMessageId}`;
          await addEvent(sql,tenantId,conversationId,'message_failed',actor,input.operation_id,row.generation_status,'failed',new Date(row.retention_expires_at),{ code:'TURN_PROCESSING_FAILED', retryable:true });
        }
      }).catch(()=>undefined);
      await ConversationCache.invalidate(tenantId,conversationId);
      throw error;
    }
  }

  static async cancel(tenantId: string, conversationId: string, actor: Actor, operationId: string) {
    const result = await withTenantContext(tenantId, async (sql: any) => {
      const [conversation] = await sql`SELECT id,active_operation_id,generation_status,retention_expires_at FROM conversations WHERE id=${conversationId} AND deletion_requested_at IS NULL FOR UPDATE`;
      if (!conversation) throw new ConversationError('CONVERSATION_NOT_FOUND', 404);
      if (conversation.active_operation_id !== operationId) return { cancelled: false, operation_id: operationId };
      await sql`UPDATE messages SET message_status='failed',safe_diagnostics=${sql.json({ status:'cancelled', code:'GENERATION_CANCELLED', retryable:true })} WHERE conversation_id=${conversationId} AND operation_id=${operationId} AND role='customer' AND message_status='accepted'`;
      await sql`UPDATE conversations SET active_operation_id=NULL,active_generation_started_at=NULL,generation_status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId} AND active_operation_id=${operationId}`;
      await addEvent(sql,tenantId,conversationId,'generation_cancelled',actor,operationId,conversation.generation_status,'failed',new Date(conversation.retention_expires_at),{ reason:'CUSTOMER_STOPPED_GENERATION' });
      return { cancelled: true, operation_id: operationId };
    });
    await ConversationCache.invalidate(tenantId, conversationId);
    return result;
  }

  private static async finalize(tenantId:string,conversationId:string,actor:Actor,operationId:string,customerMessageId:string,retention:Date,
    orchestrated:Awaited<ReturnType<typeof AgentOrchestrator.run>>,ledgerId:string,cacheStatus:string){
    await withTenantContext(tenantId,async(sql:any)=>{
      const {turn,references,generation}=orchestrated;const response=turn.grounded;
      const [conversation]=await sql`SELECT * FROM conversations WHERE id=${conversationId} FOR UPDATE`;
      if(!conversation || conversation.active_operation_id!==operationId) throw new ConversationError('GENERATION_OWNERSHIP_LOST',409);
      if(conversation.handling_mode==='human_takeover'){
        await sql`UPDATE messages SET message_status='completed',usage_request_ledger_id=${ledgerId},safe_diagnostics=${sql.json({status:'suppressed',reason:'HUMAN_TAKEOVER_STARTED_DURING_GENERATION',provider_called:true})} WHERE id=${customerMessageId}`;
        await sql`UPDATE conversations SET active_operation_id=NULL,active_generation_started_at=NULL,generation_status='completed',updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
        await addEvent(sql,tenantId,conversationId,'generation_suppressed',actor,operationId,conversation.generation_status,'completed',retention,{reason:'HUMAN_TAKEOVER_STARTED_DURING_GENERATION',provider_called:true,provider:generation.provider,model:generation.model});
        return;
      }
      const [existing]=await sql`SELECT id FROM messages WHERE conversation_id=${conversationId} AND operation_id=${operationId} AND role='assistant'`;
      if(existing) return;
      const sequence=Number(conversation.next_sequence);
      const cards=(response?.product_cards||[]) as ProductCard[];
      const [message]=await sql`INSERT INTO messages (tenant_id,conversation_id,sender_type,content,sequence_number,role,operation_id,message_status,response_state,
        product_cards,fallback,usage_request_ledger_id,encryption_version,provider,model,prompt_tokens,completion_tokens,total_tokens,safe_diagnostics,retention_expires_at)
        VALUES (${tenantId},${conversationId},'assistant',${encryptConversationValue(turn.message)},${sequence},'assistant',${operationId},'completed',${response?.state||null},
        ${sql.json(cards)},${response?.fallback?sql.json(response.fallback):null},${ledgerId},1,${generation.provider},${generation.model},${generation.prompt_tokens},${generation.completion_tokens},${generation.total_tokens},
        ${sql.json({...turn.diagnostics,turn_kind:turn.kind,handoff_requested:turn.handoff.requested,context_cache:cacheStatus,status:generation.status,route:generation.route,attempts:generation.attempts,fallback_model_used:generation.fallback_model_used,reason:generation.reason})},${retention}) RETURNING id`;
      const byReference=new Map(references.map(reference=>[reference.reference_id,reference]));
      for(const citation of response?.citations||[]){const reference=byReference.get(citation.reference_id);if(!reference)continue;await sql`INSERT INTO message_citations
        (tenant_id,message_id,reference_id,knowledge_item_id,revision_id,chunk_id,label,source_title,page,retention_expires_at)
        VALUES (${tenantId},${message.id},${citation.reference_id},${reference.knowledge_item_id},${reference.revision_id},${reference.chunk_id},${citation.label},${citation.source_title},${citation.page},${retention})`;}
      if (conversation.channel === 'whatsapp' && conversation.whatsapp_connection_id) {
        const cardWithImage = cards.find((c) => Boolean(c.image_url));
        if (cardWithImage?.image_url) {
          const priceNum = Number(cardWithImage.sale_price || cardWithImage.price);
          const formattedPrice = !isNaN(priceNum) && priceNum > 0
            ? `${cardWithImage.currency || 'LKR'} ${priceNum.toLocaleString()}`
            : `${cardWithImage.currency || ''} ${cardWithImage.price || ''}`.trim();
          const availability = cardWithImage.availability ? cardWithImage.availability.replace(/_/g, ' ') : 'in stock';
          const caption = [`🛍️ ${cardWithImage.name}`, formattedPrice ? `💰 Price: ${formattedPrice} | Status: ${availability}` : `Status: ${availability}`].join('\n').slice(0, 1024);

          await sql`INSERT INTO whatsapp_outbound_deliveries (tenant_id,connection_id,conversation_id,message_id,recipient_ciphertext,content_ciphertext,delivery_type,media_url,media_caption,step_order,next_attempt_at,retention_expires_at)
            VALUES (${tenantId},${conversation.whatsapp_connection_id},${conversationId},${message.id},${conversation.whatsapp_recipient_ciphertext},${encryptConversationValue(caption)},'image',${cardWithImage.image_url},${caption},1,CURRENT_TIMESTAMP,${retention})`;
          await sql`INSERT INTO whatsapp_outbound_deliveries (tenant_id,connection_id,conversation_id,message_id,recipient_ciphertext,content_ciphertext,delivery_type,step_order,next_attempt_at,retention_expires_at)
            VALUES (${tenantId},${conversation.whatsapp_connection_id},${conversationId},${message.id},${conversation.whatsapp_recipient_ciphertext},${encryptConversationValue(turn.message)},'text',2,CURRENT_TIMESTAMP + INTERVAL '1 second',${retention})`;
        } else {
          await sql`INSERT INTO whatsapp_outbound_deliveries (tenant_id,connection_id,conversation_id,message_id,recipient_ciphertext,content_ciphertext,delivery_type,step_order,next_attempt_at,retention_expires_at)
            VALUES (${tenantId},${conversation.whatsapp_connection_id},${conversationId},${message.id},${conversation.whatsapp_recipient_ciphertext},${encryptConversationValue(turn.message)},'text',1,CURRENT_TIMESTAMP,${retention})`;
        }
      }
      await sql`UPDATE messages SET message_status='completed',usage_request_ledger_id=${ledgerId} WHERE id=${customerMessageId}`;
      await sql`UPDATE conversations SET next_sequence=next_sequence+1,active_operation_id=NULL,active_generation_started_at=NULL,generation_status='completed',
        handling_mode=${conversation.handling_mode},status=${conversation.handling_mode},last_message_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
      const [decision]=await sql`INSERT INTO assistant_turn_decisions (tenant_id,conversation_id,operation_id,customer_message_id,assistant_message_id,contract_version,turn_kind,intent,confidence,sales_stage,next_action,policy_metadata,safe_diagnostics,retention_expires_at)
        VALUES (${tenantId},${conversationId},${operationId},${customerMessageId},${message.id},${turn.contract_version},${turn.kind},${turn.intent},${turn.confidence},${turn.sales_stage},${turn.next_action},${sql.json(turn.policy)},${sql.json(turn.diagnostics)},${retention}) RETURNING id`;
      if(cards.length)await ConversionEventService.record(sql,{tenantId,conversationId,operationId,decisionId:decision.id,eventType:turn.intent==='product_comparison'?'comparison_presented':'product_recommended',stage:turn.sales_stage,retention,metadata:{card_count:cards.length}});
      if(turn.next_action==='offer_cta')await ConversionEventService.record(sql,{tenantId,conversationId,operationId,decisionId:decision.id,eventType:'cta_presented',stage:turn.sales_stage,retention,metadata:{}});
      if(turn.handoff.requested)await ConversionEventService.record(sql,{tenantId,conversationId,operationId,decisionId:decision.id,eventType:'handoff_requested',stage:turn.sales_stage,retention,metadata:{available:turn.handoff.available,assigned:false}});
      await addEvent(sql,tenantId,conversationId,'generation_completed',actor,operationId,conversation.generation_status,'completed',retention,{sequence_number:sequence,turn_kind:turn.kind,intent:turn.intent,sales_stage:turn.sales_stage,handoff_requested:turn.handoff.requested});
    });
  }

  static async updateState(tenantId:string,conversationId:string,actor:Actor,input:{lifecycle_status?:string;handling_mode?:string}){
    return withTenantContext(tenantId,async(sql:any)=>{const [row]=await sql`SELECT * FROM conversations WHERE id=${conversationId} AND deletion_requested_at IS NULL FOR UPDATE`;
      if(!row)throw new ConversationError('CONVERSATION_NOT_FOUND',404);if(row.active_operation_id)throw new ConversationError('GENERATION_IN_PROGRESS',409);
      if(input.handling_mode||input.lifecycle_status!=='archived')throw new ConversationError('USE_TAKEOVER_STATE_MACHINE',409);
      const [activeAssignment]=await sql`SELECT id FROM conversation_assignments WHERE conversation_id=${conversationId} AND status IN ('offered','accepted')`;
      if(activeAssignment||['requested','queued','assigned'].includes(row.handoff_status))throw new ConversationError('RESOLVE_HANDOFF_BEFORE_ARCHIVE',409);
      const lifecycle=input.lifecycle_status||row.lifecycle_status;const handling=input.handling_mode||row.handling_mode;
      await sql`UPDATE conversations SET lifecycle_status=${lifecycle},handling_mode=${handling},status=${handling},updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
      await addEvent(sql,tenantId,conversationId,'conversation_state_changed',actor,null,`${row.lifecycle_status}:${row.handling_mode}`,`${lifecycle}:${handling}`,new Date(row.retention_expires_at),{});
      return mapConversation({...row,lifecycle_status:lifecycle,handling_mode:handling,status:handling,updated_at:new Date()});});
  }

  static async reset(tenantId:string,conversationId:string,actor:Actor){const current=await this.get(tenantId,conversationId);
    await this.updateState(tenantId,conversationId,actor,{lifecycle_status:'archived'});await ConversationCache.invalidate(tenantId,conversationId);
    return this.create(tenantId,actor,{channel:'playground',locale:current.locale,title:current.title},conversationId);}

  static async requestDeletion(tenantId:string,conversationId:string,actor:Actor){return withTenantContext(tenantId,async(sql:any)=>{const [row]=await sql`SELECT * FROM conversations WHERE id=${conversationId} FOR UPDATE`;
    if(!row)throw new ConversationError('CONVERSATION_NOT_FOUND',404);if(row.active_operation_id)throw new ConversationError('GENERATION_IN_PROGRESS',409);
    await addEvent(sql,tenantId,conversationId,'conversation_deletion_requested',actor,null,row.lifecycle_status,'archived',new Date(),{request_id:actor.requestId.slice(0,100)});
    await sql`INSERT INTO audit_logs (tenant_id,actor_type,actor_id,action,target_type,target_id,new_state,request_id)
      VALUES (${tenantId},'tenant_user',${actor.userId},'conversation.deletion_requested','conversation',${conversationId},${sql.json({ lifecycle_status:'archived',content_logged:false })},${actor.requestId.slice(0,100)||null})`;
    await sql`UPDATE conversations SET lifecycle_status='archived',deletion_requested_at=CURRENT_TIMESTAMP,retention_expires_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=${conversationId}`;
    await ConversationCache.invalidate(tenantId,conversationId);return {scheduled:true,conversation_id:conversationId};});}

  static async purgeExpired(limit=100){const { getDbClient }=await import('@ai-saas/shared');const rows=await getDbClient()`SELECT * FROM purge_expired_conversations(${limit})`;
    for(const row of rows)await ConversationCache.invalidate(row.tenant_id,row.conversation_id);return {purged:rows.length};}
}
