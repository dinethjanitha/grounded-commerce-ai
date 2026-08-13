import crypto from 'node:crypto';
import { localeLanguage, routingStrategySchema, routingResultSchema, withTenantContext, type RoutingResult } from '@ai-saas/shared';
import { TakeoverStateMachineService } from './takeover-state-machine.service.js';

const PRIORITY = `CASE h.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END`;
const FRESH_SECONDS = 90;
const MAX_BATCH = 100;
const supportsLanguage=(supported:string[],locale:string)=>supported.some(value=>value===locale||localeLanguage(value)===localeLanguage(locale));

function safeMessage(policy: any, available: boolean) {
  return available ? String(policy?.customer_wording?.available || "I've requested help from the team. An available agent will join when the request is accepted.") : String(policy?.customer_wording?.unavailable || "I've added your request to the support queue. The team can review the conversation when they return.");
}
function inWorkingHours(workingHours: any, timezone: string, now = new Date()) {
  if (!workingHours || typeof workingHours !== 'object' || !Object.keys(workingHours).length) return true;
  let weekday: string;
  try { weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: timezone }).format(now).toLowerCase().slice(0, 3); } catch { return false; }
  const value = workingHours[weekday] ?? workingHours[weekday === 'sun' ? '7' : String(['mon','tue','wed','thu','fri','sat','sun'].indexOf(weekday) + 1)];
  if (!value) return false;
  const ranges = Array.isArray(value) ? value : [value];
  const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone }).format(now).split(':');
  const minutes = Number(parts[0]) * 60 + Number(parts[1]);
  return ranges.some((range: any) => { const start = String(range.start || '').split(':').map(Number); const end = String(range.end || '').split(':').map(Number); if (start.length !== 2 || end.length !== 2 || start.some(Number.isNaN) || end.some(Number.isNaN)) return false; const a = start[0] * 60 + start[1]; const b = end[0] * 60 + end[1]; return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b; });
}

export class RoutingService {
  static async routeConversation(tenantId: string, conversationId: string): Promise<RoutingResult> {
    if (!tenantId) throw new Error('Authoritative tenant ID is required.');
    return withTenantContext(tenantId, async (sql: any) => {
      const [request] = await sql`SELECT h.*,c.channel,c.locale,c.retention_expires_at,q.routing_strategy_config,q.acceptance_timeout_seconds,q.supported_channels,q.supported_languages,q.required_skills,q.preferred_skills,q.is_active AS queue_active
        FROM handoff_requests h JOIN conversations c ON c.tenant_id=h.tenant_id AND c.id=h.conversation_id JOIN conversation_queues q ON q.tenant_id=h.tenant_id AND q.id=h.queue_id
        WHERE h.tenant_id=${tenantId} AND h.conversation_id=${conversationId} AND h.status IN ('requested','queued') AND (h.next_routing_at IS NULL OR h.next_routing_at<=CURRENT_TIMESTAMP) AND c.handling_mode='bot_active'
        FOR UPDATE OF h`;
      if (!request) throw Object.assign(new Error('ROUTING_REQUEST_NOT_FOUND'), { statusCode: 404 });
      return this.routeOne(sql, tenantId, request);
    });
  }

  static async routePending(tenantId: string, batchSize = MAX_BATCH): Promise<RoutingResult[]> {
    if (!tenantId) throw new Error('Authoritative tenant ID is required.');
    return withTenantContext(tenantId, async (sql: any) => {
      const requests = await sql`SELECT h.*,c.channel,c.locale,c.retention_expires_at,q.routing_strategy_config,q.acceptance_timeout_seconds,q.supported_channels,q.supported_languages,q.required_skills,q.preferred_skills,q.is_active AS queue_active
        FROM handoff_requests h JOIN conversations c ON c.tenant_id=h.tenant_id AND c.id=h.conversation_id JOIN conversation_queues q ON q.tenant_id=h.tenant_id AND q.id=h.queue_id
        WHERE h.tenant_id=${tenantId} AND h.status IN ('requested','queued') AND (h.next_routing_at IS NULL OR h.next_routing_at<=CURRENT_TIMESTAMP) AND c.handling_mode='bot_active'
        ORDER BY ${sql.unsafe(PRIORITY)}, COALESCE(h.deadline_at,'9999-12-31'::timestamptz), h.requested_at, h.id LIMIT ${Math.min(Math.max(batchSize, 1), MAX_BATCH)} FOR UPDATE OF h SKIP LOCKED`;
      const results: RoutingResult[] = [];
      for (const request of requests) results.push(await this.routeOne(sql, tenantId, request));
      return results;
    });
  }

  private static async routeOne(sql: any, tenantId: string, request: any): Promise<RoutingResult> {
    const configuredStrategy = request.routing_strategy_config?.strategy || 'manual';
    const strategy = routingStrategySchema.safeParse(configuredStrategy).success ? configuredStrategy : 'manual';
    if (!request.queue_active || strategy === 'manual') {
      await sql`UPDATE handoff_requests SET status='queued',queued_at=COALESCE(queued_at,CURRENT_TIMESTAMP),next_routing_at=NULL WHERE tenant_id=${tenantId} AND id=${request.id}`;
      await TakeoverStateMachineService.markQueued(sql,request.conversation_id);
      return this.result(request, strategy === 'manual' ? 'manual' : 'queued', null, null, 0, {}, 'manual_strategy');
    }
    const candidates = await sql`SELECT p.id,p.user_id,p.configured_presence,p.assignment_enabled,p.supported_languages,p.supported_channels,p.skills,p.working_hours,p.timezone,p.max_concurrent_conversations,p.active_conversations,p.heartbeat_at,u.is_active,u.role,CASE WHEN u.is_active THEN 'active' ELSE 'inactive' END AS membership_status,
      (p.active_conversations::numeric / NULLIF(p.max_concurrent_conversations,0)) AS normalized_workload
      FROM queue_agent_eligibility e JOIN agent_operational_profiles p ON p.tenant_id=e.tenant_id AND p.id=e.agent_profile_id JOIN users u ON u.tenant_id=p.tenant_id AND u.id=p.user_id
      WHERE e.tenant_id=${tenantId} AND e.queue_id=${request.queue_id} AND e.is_active ORDER BY p.id FOR UPDATE OF p SKIP LOCKED`;
    const rejected: Record<string, number> = {}; const eligible: any[] = [];
    for (const agent of candidates) {
      const reasons: string[] = [];
      if (agent.membership_status !== 'active') reasons.push('inactive_membership');
      if (!agent.is_active) reasons.push('inactive_user');
      if (!agent.assignment_enabled) reasons.push('assignment_disabled');
      if (agent.role !== 'agent') reasons.push('permission_denied');
      if (agent.configured_presence !== 'available') reasons.push('presence_unavailable');
      if (!agent.heartbeat_at || Date.now() - new Date(agent.heartbeat_at).getTime() > FRESH_SECONDS * 1000) reasons.push('heartbeat_stale');
      if (!request.channel || !request.supported_channels.includes(request.channel) || !agent.supported_channels.includes(request.channel)) reasons.push('channel_mismatch');
      if (!request.locale || !supportsLanguage(request.supported_languages,request.locale) || !supportsLanguage(agent.supported_languages,request.locale)) reasons.push('language_mismatch');
      const skills = new Set((agent.skills || []).map((s: string) => s.toLowerCase()));
      if ((request.required_skills || []).some((s: string) => !skills.has(s.toLowerCase()))) reasons.push('required_skill_missing');
      if (!inWorkingHours(agent.working_hours, agent.timezone)) reasons.push('outside_working_hours');
      if (Number(agent.active_conversations) >= Number(agent.max_concurrent_conversations)) reasons.push('capacity_full');
      if (reasons.length) for (const reason of reasons) rejected[reason] = (rejected[reason] || 0) + 1; else eligible.push({ ...agent, preferred: (request.preferred_skills || []).filter((s: string) => skills.has(s.toLowerCase())).length });
    }
    if (request.last_offered_agent_profile_id && eligible.length > 1) {
      const alternatives = eligible.filter((agent) => agent.id !== request.last_offered_agent_profile_id);
      if (alternatives.length) eligible.splice(0, eligible.length, ...alternatives);
    }
    if (!eligible.length) {
      await sql`UPDATE handoff_requests SET status='queued',queued_at=COALESCE(queued_at,CURRENT_TIMESTAMP),next_routing_at=CURRENT_TIMESTAMP+INTERVAL '30 seconds' WHERE tenant_id=${tenantId} AND id=${request.id}`;
      await TakeoverStateMachineService.markQueued(sql,request.conversation_id);
      return this.result(request, 'queued', null, null, 0, rejected, 'no_eligible_agent');
    }
    let selected: any;
    if (strategy === 'least_loaded') selected = eligible.sort((a, b) => Number(a.normalized_workload) - Number(b.normalized_workload) || b.preferred - a.preferred || String(a.id).localeCompare(String(b.id)))[0];
    else {
      const [cursor] = await sql`INSERT INTO routing_queue_cursors(tenant_id,queue_id,cursor) VALUES (${tenantId},${request.queue_id},0) ON CONFLICT (tenant_id,queue_id) DO UPDATE SET updated_at=CURRENT_TIMESTAMP RETURNING cursor`;
      const ordered = eligible.sort((a, b) => String(a.id).localeCompare(String(b.id))); selected = ordered[Number(cursor.cursor) % ordered.length];
      await sql`UPDATE routing_queue_cursors SET cursor=cursor+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND queue_id=${request.queue_id}`;
    }
    const operationId = crypto.randomUUID(); const assignmentId = crypto.randomUUID(); const leaseSeconds = Number(request.acceptance_timeout_seconds);
    await sql`UPDATE agent_operational_profiles SET active_conversations=active_conversations+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${selected.id} AND active_conversations<max_concurrent_conversations`;
    await sql`INSERT INTO assignment_operation_keys(tenant_id,operation_id,action_type,entity_id,retention_expires_at) VALUES (${tenantId},${operationId},'assignment_offer',${assignmentId},${request.retention_expires_at})`;
    const [offer] = await sql`INSERT INTO conversation_assignments(id,tenant_id,conversation_id,handoff_request_id,queue_id,agent_profile_id,status,operation_id,lease_expires_at,retention_expires_at,routing_strategy,routing_metadata,reservation_units) VALUES (${assignmentId},${tenantId},${request.conversation_id},${request.id},${request.queue_id},${selected.id},'offered',${operationId},CURRENT_TIMESTAMP+make_interval(secs=>${leaseSeconds}),${request.retention_expires_at},${strategy},${sql.json({preferred_skill_matches:selected.preferred,attempt:Number(request.reassignment_attempt||0)})},1) RETURNING *`;
    await sql`UPDATE handoff_requests SET status='assigned',assigned_at=CURRENT_TIMESTAMP,last_offered_agent_profile_id=${selected.id},next_routing_at=NULL WHERE tenant_id=${tenantId} AND id=${request.id}`;
    await TakeoverStateMachineService.markOffered(sql,request.conversation_id);
    await sql`INSERT INTO conversation_operational_events(tenant_id,conversation_id,operation_id,event_type,safe_metadata,retention_expires_at) VALUES (${tenantId},${request.conversation_id},${operationId},'assignment_offered',${sql.json({queue_id:request.queue_id,agent_profile_id:selected.id,strategy,attempt:Number(request.reassignment_attempt||0)})},${request.retention_expires_at})`;
    return this.result(request, 'offered', offer.id, selected.id, eligible.length, rejected, `${strategy}_selected`);
  }

  static async expireOffers(tenantId: string, batchSize = MAX_BATCH) { return withTenantContext(tenantId, async (sql: any) => {
    const rows = await sql`SELECT a.*,h.reassignment_attempt,h.retention_expires_at AS request_retention FROM conversation_assignments a JOIN handoff_requests h ON h.tenant_id=a.tenant_id AND h.id=a.handoff_request_id WHERE a.tenant_id=${tenantId} AND a.status='offered' AND a.lease_expires_at<=CURRENT_TIMESTAMP ORDER BY a.lease_expires_at,a.id LIMIT ${Math.min(Math.max(batchSize,1),MAX_BATCH)} FOR UPDATE OF a SKIP LOCKED`;
    for (const row of rows) { await sql`UPDATE conversation_assignments SET status='expired',expired_at=CURRENT_TIMESTAMP,release_reason='acceptance_timeout',reservation_units=0 WHERE tenant_id=${tenantId} AND id=${row.id}`; if(Number(row.reservation_units)===1)await sql`UPDATE agent_operational_profiles SET active_conversations=GREATEST(0,active_conversations-1),updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND id=${row.agent_profile_id}`; await sql`UPDATE handoff_requests SET status='queued',queued_at=CURRENT_TIMESTAMP,reassignment_attempt=LEAST(20,reassignment_attempt+1),next_routing_at=CURRENT_TIMESTAMP+make_interval(secs=>LEAST(300,POWER(2,LEAST(8,reassignment_attempt)))) ,last_offered_agent_profile_id=${row.agent_profile_id} WHERE tenant_id=${tenantId} AND id=${row.handoff_request_id} AND status='assigned'`; await TakeoverStateMachineService.markQueued(sql,row.conversation_id); await sql`INSERT INTO conversation_operational_events(tenant_id,conversation_id,event_type,safe_metadata,retention_expires_at) VALUES (${tenantId},${row.conversation_id},'assignment_offer_expired',${sql.json({assignment_id:row.id,reason_code:'ACCEPTANCE_TIMEOUT'})},${row.request_retention})`; }
    return rows.length;
  }); }

  static async diagnostics(tenantId: string, queueId: string) { return withTenantContext(tenantId, async (sql: any) => { const [row] = await sql`SELECT q.id AS queue_id,q.routing_strategy_config->>'strategy' AS strategy,COUNT(DISTINCT CASE WHEN h.status IN ('requested','queued') THEN h.id END)::int AS queued_request_count,COUNT(DISTINCT CASE WHEN a.status='offered' THEN a.id END)::int AS active_offer_count,COUNT(DISTINCT p.id) FILTER (WHERE p.configured_presence='available' AND p.assignment_enabled AND p.active_conversations<p.max_concurrent_conversations AND p.heartbeat_at>CURRENT_TIMESTAMP-INTERVAL '90 seconds')::int AS eligible_agent_count FROM conversation_queues q LEFT JOIN handoff_requests h ON h.tenant_id=q.tenant_id AND h.queue_id=q.id LEFT JOIN conversation_assignments a ON a.tenant_id=q.tenant_id AND a.queue_id=q.id LEFT JOIN queue_agent_eligibility e ON e.tenant_id=q.tenant_id AND e.queue_id=q.id AND e.is_active LEFT JOIN agent_operational_profiles p ON p.tenant_id=e.tenant_id AND p.id=e.agent_profile_id WHERE q.tenant_id=${tenantId} AND q.id=${queueId} GROUP BY q.id`; return row || { queue_id:queueId, strategy:'manual', queued_request_count:0, active_offer_count:0, eligible_agent_count:0 }; }); }
  private static result(request: any, status: any, assignmentId: string|null, agentId: string|null, count: number, rejected: Record<string,number>, reason: string): RoutingResult { return routingResultSchema.parse({ contract_version:'routing-result-v1',status,tenant_id:request.tenant_id,conversation_id:request.conversation_id,handoff_request_id:request.id,queue_id:request.queue_id,assignment_id:assignmentId,agent_profile_id:agentId,strategy:request.routing_strategy_config?.strategy || 'manual',customer_safe_message:safeMessage(null,status==='offered'),diagnostics:{eligible_agent_count:count,rejected_counts:rejected,selected_reason:reason,attempt:Number(request.reassignment_attempt||0)}}); }
}
