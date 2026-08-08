import { rollingSummarySchema, type RollingSummary, withTenantContext } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { ConversationCache } from './conversation.cache.js';
import { decryptConversationValue, encryptConversationValue } from './conversation.crypto.js';

export type BoundedConversationContext = {
  summary_version: 'conversation-summary-v1' | null;
  summary: string | null;
  handback_memory: string | null;
  recent_turns: Array<{ role: 'customer' | 'assistant'; content: string }>;
  token_estimate: number;
  authority: 'customer_context_only';
};

function tokens(value: string) { return Math.ceil(value.length / 4); }
function boundedTurns(rows: any[], ceiling: number) {
  const selected: Array<{ role: 'customer' | 'assistant'; content: string }> = [];
  let used = 0;
  for (const row of rows) {
    const content = decryptConversationValue(row.content, Number(row.encryption_version));
    const cost = tokens(content) + 6;
    if (selected.length >= env.CONVERSATION_RECENT_TURNS || used + cost > ceiling) break;
    selected.unshift({ role: row.role, content }); used += cost;
  }
  return { selected, used };
}

export class ConversationContextService {
  static async build(tenantId: string, conversationId: string, beforeSequence: number) {
    const cached = await ConversationCache.get<{ beforeSequence: number; context: BoundedConversationContext }>(tenantId, conversationId);
    if (cached?.beforeSequence === beforeSequence) return { ...cached.context, cache_status: 'hit' as const };
    const context = await withTenantContext(tenantId, async (sql: any) => {
      const summaries = await sql`
        SELECT format_version, covered_through_sequence, summary_ciphertext, encryption_version
        FROM conversation_summaries WHERE conversation_id=${conversationId} AND covered_through_sequence < ${beforeSequence}
        ORDER BY covered_through_sequence DESC LIMIT 1
      `;
      const summaryRow = summaries[0];
      const rawSummary = summaryRow ? decryptConversationValue(summaryRow.summary_ciphertext, Number(summaryRow.encryption_version)) : null;
      const summary = rawSummary ? rawSummary.slice(0, Math.min(6_000, env.CONVERSATION_CONTEXT_MAX_TOKENS * 4)) : null;
      const [conversation]=await sql`SELECT handback_memory_ciphertext,handback_memory_encryption_version FROM conversations WHERE id=${conversationId}`;
      const handbackRaw=conversation?.handback_memory_ciphertext?decryptConversationValue(conversation.handback_memory_ciphertext,Number(conversation.handback_memory_encryption_version)):null;
      const handbackMemory=handbackRaw?handbackRaw.slice(0,1200):null;
      const summaryCost = (summary ? tokens(summary) : 0)+(handbackMemory?tokens(handbackMemory):0);
      const rows = await sql`
        SELECT role, content, encryption_version FROM messages
        WHERE conversation_id=${conversationId} AND sequence_number < ${beforeSequence}
          AND role IN ('customer','assistant') AND message_status='completed'
          AND sequence_number > ${summaryRow?.covered_through_sequence || 0}
        ORDER BY sequence_number DESC LIMIT ${env.CONVERSATION_RECENT_TURNS}
      `;
      const { selected, used } = boundedTurns(rows, Math.max(0, env.CONVERSATION_CONTEXT_MAX_TOKENS - summaryCost));
      return { summary_version: summary ? 'conversation-summary-v1' as const : null, summary,handback_memory:handbackMemory,
        recent_turns: selected, token_estimate: summaryCost + used, authority: 'customer_context_only' as const };
    });
    await ConversationCache.set(tenantId, conversationId, { beforeSequence, context });
    return { ...context, cache_status: 'miss' as const };
  }

  static async rollup(tenantId: string, conversationId: string, retentionExpiresAt: Date) {
    await withTenantContext(tenantId, async (sql: any) => {
      const [latest] = await sql`
        SELECT covered_through_sequence, summary_ciphertext, encryption_version
        FROM conversation_summaries WHERE conversation_id=${conversationId}
        ORDER BY covered_through_sequence DESC LIMIT 1
      `;
      const [bounds] = await sql`SELECT COALESCE(MAX(sequence_number),0)::INTEGER AS maximum FROM messages WHERE conversation_id=${conversationId}`;
      const cutoff = Number(bounds.maximum) - env.CONVERSATION_RECENT_TURNS;
      if (cutoff <= Number(latest?.covered_through_sequence || 0)) return;
      const rows = await sql`
        SELECT sequence_number, role, content, encryption_version FROM messages
        WHERE conversation_id=${conversationId} AND sequence_number > ${Number(latest?.covered_through_sequence || 0)}
          AND sequence_number <= ${cutoff} AND role IN ('customer','assistant') AND message_status='completed'
        ORDER BY sequence_number
      `;
      if (!rows.length) return;
      let prior: RollingSummary | null = null;
      if (latest) prior = rollingSummarySchema.parse(JSON.parse(decryptConversationValue(latest.summary_ciphertext, Number(latest.encryption_version))));
      const customerText = rows.filter((row: any) => row.role === 'customer').map((row: any) => decryptConversationValue(row.content, Number(row.encryption_version)).replace(/[\r\n]+/g, ' ').slice(0, 240));
      const summary = rollingSummarySchema.parse({
        format_version: 'conversation-summary-v1', covered_through_sequence: cutoff,
        customer_preferences: [...(prior?.customer_preferences || []), ...customerText.filter((text: string) => /\b(prefer|need|want|like|looking for|budget)\b/i.test(text))].slice(-10),
        recent_topics: [...(prior?.recent_topics || []), ...customerText.map((text: string) => text.slice(0, 160))].slice(-10),
        safety_note: 'Customer context only. Re-retrieve all business facts.',
      });
      const serialized = JSON.stringify(summary);
      await sql`
        INSERT INTO conversation_summaries (tenant_id, conversation_id, format_version, covered_through_sequence,
          summary_ciphertext, encryption_version, token_estimate, retention_expires_at)
        VALUES (${tenantId}, ${conversationId}, ${summary.format_version}, ${cutoff}, ${encryptConversationValue(serialized)}, 1,
          ${tokens(serialized)}, ${retentionExpiresAt}) ON CONFLICT DO NOTHING
      `;
    });
  }
}
