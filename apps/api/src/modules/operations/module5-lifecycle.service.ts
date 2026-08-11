import { withTenantContext } from '@ai-saas/shared';

const MAX_BATCH = 100;

export class Module5LifecycleService {
  static async reconcileTenant(tenantId: string, batchSize = 25) {
    const limit = Math.min(Math.max(batchSize, 1), MAX_BATCH);
    return withTenantContext(tenantId, async (sql: any) => {
      const invalid = await sql`
        SELECT a.*,c.handling_mode,c.retention_expires_at AS conversation_retention,h.id AS active_handoff_id
        FROM conversation_assignments a
        JOIN conversations c ON c.tenant_id=a.tenant_id AND c.id=a.conversation_id
        JOIN agent_operational_profiles p ON p.tenant_id=a.tenant_id AND p.id=a.agent_profile_id
        JOIN users u ON u.tenant_id=p.tenant_id AND u.id=p.user_id
        LEFT JOIN handoff_requests h ON h.tenant_id=a.tenant_id AND h.id=a.handoff_request_id
          AND h.status IN ('requested','queued','assigned')
        WHERE a.tenant_id=${tenantId} AND a.status IN ('offered','accepted') AND (
          NOT u.is_active OR u.role<>'agent' OR NOT p.assignment_enabled
          OR p.configured_presence IN ('away','offline')
          OR p.heartbeat_at IS NULL OR p.heartbeat_at<CURRENT_TIMESTAMP-INTERVAL '90 seconds'
        )
        ORDER BY a.offered_at,a.id LIMIT ${limit} FOR UPDATE OF a,p,c SKIP LOCKED`;

      for (const row of invalid) {
        await sql`UPDATE conversation_assignments SET
          status=${row.status==='accepted'?'released':'expired'},
          released_at=CASE WHEN ${row.status}='accepted' THEN CURRENT_TIMESTAMP ELSE released_at END,
          expired_at=CASE WHEN ${row.status}='offered' THEN CURRENT_TIMESTAMP ELSE expired_at END,
          release_reason='inactive_agent_recovery',reservation_units=0
          WHERE tenant_id=${tenantId} AND id=${row.id} AND status=${row.status}`;
        if (Number(row.reservation_units) === 1) {
          await sql`UPDATE agent_operational_profiles SET active_conversations=GREATEST(0,active_conversations-1),updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${row.agent_profile_id}`;
        }
        if (row.active_handoff_id) {
          await sql`UPDATE handoff_requests SET status='queued',queued_at=COALESCE(queued_at,CURRENT_TIMESTAMP),assigned_at=NULL,next_routing_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${row.active_handoff_id}`;
          await sql`UPDATE conversations SET takeover_state='queued',handoff_status='queued',takeover_state_version=takeover_state_version+1,
            handling_mode=CASE WHEN ${row.status}='accepted' THEN 'human_takeover' ELSE 'bot_active' END,
            status=CASE WHEN ${row.status}='accepted' THEN 'human_takeover' ELSE 'bot_active' END,updated_at=CURRENT_TIMESTAMP
            WHERE tenant_id=${tenantId} AND id=${row.conversation_id}`;
        }
        await sql`INSERT INTO conversation_operational_events(tenant_id,conversation_id,event_type,safe_metadata,retention_expires_at)
          VALUES(${tenantId},${row.conversation_id},'assignment_recovered',${sql.json({reason_code:'INACTIVE_AGENT',assignment_id:row.id})},${row.conversation_retention})`;
      }

      const expiredTransfers = await sql`UPDATE conversation_transfer_intents SET status='cancelled',safe_reason_code='TRANSFER_EXPIRED'
        WHERE tenant_id=${tenantId} AND status='pending' AND expires_at<=CURRENT_TIMESTAMP RETURNING id`;
      const repaired = await sql`WITH drift AS (
          SELECT p.id,COALESCE((SELECT COUNT(*)::integer FROM conversation_assignments a
            WHERE a.tenant_id=p.tenant_id AND a.agent_profile_id=p.id AND a.status IN ('offered','accepted') AND a.reservation_units=1),0) expected
          FROM agent_operational_profiles p WHERE p.tenant_id=${tenantId}
          ORDER BY p.id LIMIT ${limit} FOR UPDATE SKIP LOCKED
        ) UPDATE agent_operational_profiles p SET active_conversations=drift.expected,updated_at=CURRENT_TIMESTAMP
          FROM drift WHERE p.tenant_id=${tenantId} AND p.id=drift.id AND p.active_conversations<>drift.expected RETURNING p.id`;
      return { recovered_assignments: invalid.length, expired_transfers: expiredTransfers.length, repaired_workloads: repaired.length };
    });
  }
}
