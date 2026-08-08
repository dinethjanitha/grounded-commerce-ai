import Redis from 'ioredis';
import { AgentProfileUpdateDto, AgentPresenceUpdateDto, AgentListQueryDto, getDbClient, withTenantContext } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import type { AuditContext } from './tenant.service.js';

const HEARTBEAT_TTL_SECONDS = 90;
const AGENT_ROLES = ['owner', 'admin', 'agent'];
let redisClient: Redis | null = null;

function redis() {
  if (!redisClient) redisClient = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false });
  return redisClient;
}
function heartbeatKey(tenantId: string, agentId: string) { return `agent-presence:v1:${tenantId}:${agentId}:heartbeat`; }
async function setHeartbeat(tenantId: string, agentId: string) {
  try {
    const client = redis();
    if (client.status === 'wait') await client.connect();
    await client.set(heartbeatKey(tenantId, agentId), String(Date.now()), 'EX', HEARTBEAT_TTL_SECONDS);
    return true;
  } catch { return false; }
}
async function heartbeatFresh(tenantId: string, agentId: string, heartbeatAt: string | null) {
  try {
    const client = redis();
    if (client.status === 'wait') await client.connect();
    return (await client.exists(heartbeatKey(tenantId, agentId))) === 1;
  } catch {
    return Boolean(heartbeatAt && Date.now() - new Date(heartbeatAt).getTime() <= HEARTBEAT_TTL_SECONDS * 1000);
  }
}
function effective(row: any, fresh: boolean) {
  const active = Boolean(row.is_active);
  const roleCapable = AGENT_ROLES.includes(row.role);
  const atCapacity = Number(row.active_conversations) >= Number(row.max_concurrent_conversations);
  const eligible = active && roleCapable && row.configured_presence === 'available' && fresh && row.assignment_enabled && !atCapacity;
  return { ...row, heartbeat_fresh: fresh, effective_presence: eligible ? 'available' : (active && row.configured_presence !== 'offline' ? 'unavailable' : 'offline'), eligible };
}

export class AgentService {
  private static async audit(sql: any, tenantId: string, context: AuditContext, action: string, targetId: string, previous: unknown, next: unknown) {
    await sql`INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, target_type, target_id, previous_state, new_state, ip_address, request_id)
      VALUES (${tenantId}, 'tenant_user', ${context.actorId}, ${action}, 'agent_operational_profile', ${targetId}, ${previous ? sql.json(previous) : null}, ${next ? sql.json(next) : null}, ${context.ipAddress || null}, ${context.requestId || null})`;
  }

  static async getOrCreate(tenantId: string, userId: string) {
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`SELECT u.id AS user_id, u.email, u.full_name, u.role, u.is_active, u.deactivated_at,
        p.id, p.configured_presence, p.presence_reason, p.assignment_enabled, p.supported_languages, p.supported_channels,
        p.skills, p.departments, p.working_hours, p.timezone, p.max_concurrent_conversations, p.active_conversations,
        p.heartbeat_at, p.created_at, p.updated_at
        FROM users u LEFT JOIN agent_operational_profiles p ON p.tenant_id=u.tenant_id AND p.user_id=u.id
        WHERE u.tenant_id=${tenantId} AND u.id=${userId}`;
      const row = rows[0];
      if (!row || !AGENT_ROLES.includes(row.role)) throw Object.assign(new Error('This account is not eligible for agent operations.'), { statusCode: 403 });
      if (!row.id) {
        const created = await sql`INSERT INTO agent_operational_profiles (tenant_id,user_id) VALUES (${tenantId},${userId})
          RETURNING id, configured_presence, presence_reason, assignment_enabled, supported_languages, supported_channels, skills, departments, working_hours, timezone, max_concurrent_conversations, active_conversations, heartbeat_at, created_at, updated_at`;
        return effective({ ...row, ...created[0] }, false);
      }
      return effective(row, await heartbeatFresh(tenantId, userId, row.heartbeat_at));
    });
  }

  static async list(tenantId: string, query: AgentListQueryDto) {
    const offset = (query.page - 1) * query.limit;
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`SELECT u.id AS user_id, u.email, u.full_name, u.role, u.is_active, u.deactivated_at,
        p.id, COALESCE(p.configured_presence,'offline') AS configured_presence, p.presence_reason,
        COALESCE(p.assignment_enabled,true) AS assignment_enabled, COALESCE(p.supported_languages, ARRAY['en']::text[]) AS supported_languages,
        COALESCE(p.supported_channels, ARRAY['web']::text[]) AS supported_channels, COALESCE(p.skills, ARRAY[]::text[]) AS skills,
        COALESCE(p.departments, ARRAY[]::text[]) AS departments, COALESCE(p.working_hours,'{}'::jsonb) AS working_hours,
        COALESCE(p.timezone,'UTC') AS timezone, COALESCE(p.max_concurrent_conversations,5) AS max_concurrent_conversations,
        COALESCE(p.active_conversations,0) AS active_conversations, p.heartbeat_at, p.created_at, p.updated_at,
        COUNT(*) OVER() AS total_count
        FROM users u LEFT JOIN agent_operational_profiles p ON p.tenant_id=u.tenant_id AND p.user_id=u.id
        WHERE u.tenant_id=${tenantId} AND u.role IN ('owner','admin','agent')
          AND (${query.search}='' OR u.email ILIKE ${`%${query.search}%`} OR u.full_name ILIKE ${`%${query.search}%`})
          AND (CAST(${query.presence ?? null} AS TEXT) IS NULL
            OR COALESCE(p.configured_presence,'offline')=CAST(${query.presence ?? null} AS TEXT))
        ORDER BY u.full_name ASC LIMIT ${query.limit} OFFSET ${offset}`;
      const mapped = await Promise.all(rows.map(async (row: any) => effective(row, await heartbeatFresh(tenantId, row.user_id, row.heartbeat_at))));
      const filtered = query.eligible_only ? mapped.filter((row) => row.eligible) : mapped;
      return { agents: filtered, page: query.page, limit: query.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async updateProfile(tenantId: string, agentId: string, dto: AgentProfileUpdateDto, context: AuditContext) {
    return withTenantContext(tenantId, async (sql) => {
      const current = await sql`SELECT p.*, u.role, u.is_active FROM agent_operational_profiles p JOIN users u ON u.id=p.user_id AND u.tenant_id=p.tenant_id WHERE p.tenant_id=${tenantId} AND p.user_id=${agentId} FOR UPDATE`;
      if (!current.length || !AGENT_ROLES.includes(current[0].role) || !current[0].is_active) throw Object.assign(new Error('Active agent profile was not found.'), { statusCode: 404 });
      if (dto.max_concurrent_conversations !== undefined && dto.max_concurrent_conversations < Number(current[0].active_conversations)) throw Object.assign(new Error('Maximum capacity cannot be lower than current workload.'), { statusCode: 400 });
      const rows = await sql`UPDATE agent_operational_profiles SET assignment_enabled=COALESCE(${dto.assignment_enabled ?? null},assignment_enabled),
        supported_languages=COALESCE(${dto.supported_languages ? sql.array(dto.supported_languages) : null},supported_languages),
        supported_channels=COALESCE(${dto.supported_channels ? sql.array(dto.supported_channels) : null},supported_channels),
        skills=COALESCE(${dto.skills ? sql.array(dto.skills) : null},skills), departments=COALESCE(${dto.departments ? sql.array(dto.departments) : null},departments),
        working_hours=COALESCE(${dto.working_hours ? sql.json(dto.working_hours as any) : null},working_hours), timezone=COALESCE(${dto.timezone ?? null},timezone),
        max_concurrent_conversations=COALESCE(${dto.max_concurrent_conversations ?? null},max_concurrent_conversations), updated_at=CURRENT_TIMESTAMP
        WHERE tenant_id=${tenantId} AND user_id=${agentId}
        RETURNING *`;
      await this.audit(sql, tenantId, context, 'agent.profile_updated', agentId, current[0], rows[0]);
      return effective({ ...current[0], ...rows[0] }, await heartbeatFresh(tenantId, agentId, rows[0].heartbeat_at));
    });
  }

  static async updatePresence(tenantId: string, agentId: string, dto: AgentPresenceUpdateDto, context: AuditContext) {
    return withTenantContext(tenantId, async (sql) => {
      const profile = await sql`SELECT p.*, u.role, u.is_active FROM agent_operational_profiles p JOIN users u ON u.id=p.user_id AND u.tenant_id=p.tenant_id WHERE p.tenant_id=${tenantId} AND p.user_id=${agentId} FOR UPDATE`;
      if (!profile.length || !AGENT_ROLES.includes(profile[0].role) || !profile[0].is_active) throw Object.assign(new Error('Active agent profile was not found.'), { statusCode: 403 });
      if (dto.presence === 'available' && Number(profile[0].active_conversations) >= Number(profile[0].max_concurrent_conversations)) throw Object.assign(new Error('Agent is at capacity and cannot become available.'), { statusCode: 400 });
      const rows = await sql`UPDATE agent_operational_profiles SET configured_presence=${dto.presence}, presence_reason=${dto.reason ?? null}, updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND user_id=${agentId} RETURNING *`;
      await this.audit(sql, tenantId, context, 'agent.presence_changed', agentId, profile[0], rows[0]);
      await setHeartbeat(tenantId, agentId);
      return effective({ ...profile[0], ...rows[0] }, await heartbeatFresh(tenantId, agentId, rows[0].heartbeat_at));
    });
  }

  static async heartbeat(tenantId: string, agentId: string, context: AuditContext) {
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`UPDATE agent_operational_profiles p SET heartbeat_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP FROM users u WHERE p.tenant_id=${tenantId} AND p.user_id=${agentId} AND u.id=p.user_id AND u.tenant_id=p.tenant_id AND u.is_active AND u.role IN ('owner','admin','agent') RETURNING p.*,u.role,u.is_active`;
      if (!rows.length) throw Object.assign(new Error('Active agent profile was not found.'), { statusCode: 403 });
      await setHeartbeat(tenantId, agentId);
      return effective(rows[0], true);
    });
  }

  static async adjustWorkload(tenantId: string, agentId: string, delta: number) {
    if (!Number.isInteger(delta) || Math.abs(delta) > 1) throw new Error('Workload changes must be a single increment or decrement.');
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`UPDATE agent_operational_profiles SET active_conversations=GREATEST(0, active_conversations + ${delta}), updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND user_id=${agentId} AND (${delta}<0 OR active_conversations<max_concurrent_conversations) RETURNING active_conversations`;
      if (!rows.length) throw Object.assign(new Error('Agent profile was not found or is already at capacity.'), { statusCode: 409 });
      return Number(rows[0].active_conversations);
    });
  }
}

export function closeAgentPresenceRedis() { if (redisClient) { redisClient.disconnect(); redisClient = null; } }
