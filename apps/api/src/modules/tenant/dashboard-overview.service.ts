import { withTenantContext } from '@ai-saas/shared';

type DashboardRangeDays = 7 | 30 | 90;

function percentChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function iso(value: unknown) {
  return value ? new Date(String(value)).toISOString() : null;
}

export class DashboardOverviewService {
  static async get(tenantId: string, userId: string, days: DashboardRangeDays) {
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    const previousFrom = new Date(from.getTime() - days * 86_400_000);

    return withTenantContext(tenantId, async (sql: any) => {
      const [totals, previousTotals, channelRows, dailyRows, teamRows, recentRows, securityRows] = await Promise.all([
        sql`SELECT
          COUNT(*)::int AS conversations,
          COUNT(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM messages customer_message
            WHERE customer_message.tenant_id=c.tenant_id AND customer_message.conversation_id=c.id AND customer_message.role='customer'
          ))::int AS eligible,
          COUNT(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM messages customer_message
            WHERE customer_message.tenant_id=c.tenant_id AND customer_message.conversation_id=c.id AND customer_message.role='customer'
          ) AND EXISTS (
            SELECT 1 FROM messages assistant_message
            WHERE assistant_message.tenant_id=c.tenant_id AND assistant_message.conversation_id=c.id
              AND assistant_message.role='assistant' AND assistant_message.message_status='completed'
          ) AND NOT EXISTS (
            SELECT 1 FROM messages human_message
            WHERE human_message.tenant_id=c.tenant_id AND human_message.conversation_id=c.id AND human_message.role='human'
          ) AND NOT EXISTS (
            SELECT 1 FROM handoff_requests handoff
            WHERE handoff.tenant_id=c.tenant_id AND handoff.conversation_id=c.id
          ))::int AS ai_contained
        FROM conversations c WHERE c.tenant_id=${tenantId} AND c.created_at>=${from} AND c.created_at<${to}`,
        sql`SELECT COUNT(*)::int AS conversations FROM conversations
          WHERE tenant_id=${tenantId} AND created_at>=${previousFrom} AND created_at<${from}`,
        sql`SELECT channel,COUNT(*)::int AS count FROM conversations
          WHERE tenant_id=${tenantId} AND created_at>=${from} AND created_at<${to}
          GROUP BY channel ORDER BY channel`,
        sql`SELECT DATE_TRUNC('day',created_at AT TIME ZONE 'UTC')::date::text AS day,
          COUNT(*)::int AS conversations,
          COUNT(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM messages assistant_message
            WHERE assistant_message.tenant_id=conversations.tenant_id AND assistant_message.conversation_id=conversations.id
              AND assistant_message.role='assistant' AND assistant_message.message_status='completed'
          ) AND NOT EXISTS (
            SELECT 1 FROM messages human_message
            WHERE human_message.tenant_id=conversations.tenant_id AND human_message.conversation_id=conversations.id AND human_message.role='human'
          ) AND NOT EXISTS (
            SELECT 1 FROM handoff_requests handoff
            WHERE handoff.tenant_id=conversations.tenant_id AND handoff.conversation_id=conversations.id
          ))::int AS ai_contained
          FROM conversations WHERE tenant_id=${tenantId} AND created_at>=${from} AND created_at<${to}
          GROUP BY DATE_TRUNC('day',created_at AT TIME ZONE 'UTC')::date ORDER BY day`,
        sql`SELECT COUNT(*) FILTER (WHERE u.is_active)::int AS active,
          COUNT(*) FILTER (WHERE u.is_active AND p.configured_presence='available'
            AND p.heartbeat_at>CURRENT_TIMESTAMP-INTERVAL '90 seconds')::int AS online
          FROM users u LEFT JOIN agent_operational_profiles p ON p.tenant_id=u.tenant_id AND p.user_id=u.id
          WHERE u.tenant_id=${tenantId}`,
        sql`SELECT c.id,c.channel,c.title,c.lifecycle_status,c.handling_mode,c.takeover_state,
          c.last_message_at,c.created_at,COALESCE(NULLIF(cc.display_name,''),'Anonymous customer') AS customer_name,
          EXISTS (SELECT 1 FROM messages hm WHERE hm.tenant_id=c.tenant_id AND hm.conversation_id=c.id AND hm.role='human') AS human_assisted
          FROM conversations c LEFT JOIN conversation_customers cc ON cc.tenant_id=c.tenant_id AND cc.id=c.customer_id
          WHERE c.tenant_id=${tenantId}
          ORDER BY COALESCE(c.last_message_at,c.created_at) DESC,c.id DESC LIMIT 6`,
        sql`SELECT u.email_verified_at,u.mfa_enabled,u.locked_until,
          EXISTS (SELECT 1 FROM refresh_tokens r WHERE r.tenant_id=u.tenant_id AND r.user_id=u.id
            AND r.revoked_at IS NULL AND r.expires_at>CURRENT_TIMESTAMP) AS active_session
          FROM users u WHERE u.tenant_id=${tenantId} AND u.id=${userId}`,
      ]);

      const total = Number(totals[0]?.conversations || 0);
      const previous = Number(previousTotals[0]?.conversations || 0);
      const eligible = Number(totals[0]?.eligible || 0);
      const contained = Number(totals[0]?.ai_contained || 0);
      const channelTotal = channelRows.reduce((sum: number, row: any) => sum + Number(row.count), 0);
      const byDay = new Map(dailyRows.map((row: any) => [String(row.day), row]));
      const series = Array.from({ length: days }, (_, index) => {
        const day = new Date(from.getTime() + index * 86_400_000).toISOString().slice(0, 10);
        const row: any = byDay.get(day);
        return { day, conversations: Number(row?.conversations || 0), ai_contained: Number(row?.ai_contained || 0) };
      });
      const security = securityRows[0] || {};
      const checks = [
        { key: 'email_verified', label: 'Email ownership verified', complete: Boolean(security.email_verified_at) },
        { key: 'mfa_enabled', label: 'Account MFA enabled', complete: Boolean(security.mfa_enabled) },
        { key: 'account_unlocked', label: 'Account has no active lock', complete: !security.locked_until || new Date(security.locked_until).getTime() <= Date.now() },
        { key: 'session_protected', label: 'Protected session active', complete: Boolean(security.active_session) },
      ];

      return {
        contract_version: 'tenant-dashboard-overview-v1',
        generated_at: new Date().toISOString(),
        range: { days, from: from.toISOString(), to: to.toISOString() },
        summary: {
          conversations: total,
          conversation_change_percent: percentChange(total, previous),
          ai_contained: contained,
          ai_containment_rate: eligible ? Math.round((contained / eligible) * 1000) / 10 : null,
          active_team_members: Number(teamRows[0]?.active || 0),
          online_team_members: Number(teamRows[0]?.online || 0),
        },
        conversation_series: series,
        channels: channelRows.map((row: any) => ({
          channel: row.channel,
          count: Number(row.count),
          percentage: channelTotal ? Math.round((Number(row.count) / channelTotal) * 1000) / 10 : 0,
        })),
        recent_conversations: recentRows.map((row: any) => ({
          id: row.id,
          customer_name: row.customer_name,
          title: row.title || 'Untitled conversation',
          channel: row.channel,
          status: row.lifecycle_status === 'resolved' ? 'resolved' : row.handling_mode === 'human_takeover' ? 'human_active' :
            ['handoff_requested', 'queued', 'assigned'].includes(row.takeover_state) ? 'waiting_for_team' : row.human_assisted ? 'human_assisted' : 'ai_active',
          last_activity_at: iso(row.last_message_at || row.created_at),
        })),
        security: { score: checks.filter((check) => check.complete).length * 25, checks },
      };
    });
  }
}
