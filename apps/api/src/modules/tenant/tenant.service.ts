import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import {
  AcceptInvitationDto,
  CreateInvitationDto,
  getDbClient,
  PaginationDto,
  TenantUpdateDto,
  UpdateMemberDto,
  withTenantContext,
} from '@ai-saas/shared';
import { EmailService } from '../account/email.service.js';

export interface AuditContext {
  actorId: string;
  actorRole: string;
  ipAddress?: string;
  requestId?: string;
}

export class TenantService {
  private static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private static async audit(sql: any, tenantId: string, context: AuditContext, action: string,
    targetType: string, targetId: string | null, previousState: unknown, newState: unknown, reason?: string) {
    await sql`
      INSERT INTO audit_logs (
        tenant_id, actor_type, actor_id, action, target_type, target_id,
        previous_state, new_state, ip_address, request_id, reason
      ) VALUES (
        ${tenantId}, 'tenant_user', ${context.actorId}, ${action}, ${targetType}, ${targetId},
        ${previousState ? sql.json(previousState) : null}, ${newState ? sql.json(newState) : null},
        ${context.ipAddress || null}, ${context.requestId || null}, ${reason || null}
      )
    `;
  }

  static async getTenant(tenantId: string) {
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`
        SELECT id, name, domain, vertical, plan_tier, monthly_message_quota,
          custom_branding, settings, status, created_at, updated_at
        FROM tenants WHERE id = ${tenantId}
      `;
      return rows[0];
    });
  }

  static async updateTenant(tenantId: string, dto: TenantUpdateDto, context: AuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const previousRows = await sql`
        SELECT id, name, domain, vertical, custom_branding, settings FROM tenants WHERE id = ${tenantId} FOR UPDATE
      `;
      const previous = previousRows[0];
      if (!previous) throw new Error('Company was not found.');
      try {
        const rows = await sql`
          UPDATE tenants SET
            name = COALESCE(${dto.name ?? null}, name),
            domain = COALESCE(${dto.domain ?? null}, domain),
            vertical = COALESCE(${dto.vertical ?? null}, vertical),
            settings = COALESCE(${dto.settings ? sql.json(dto.settings) : null}, settings),
            custom_branding = COALESCE(${dto.custom_branding ? sql.json(dto.custom_branding) : null}, custom_branding),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ${tenantId}
          RETURNING id, name, domain, vertical, plan_tier, monthly_message_quota,
            custom_branding, settings, status, created_at, updated_at
        `;
        await this.audit(sql, tenantId, context, 'tenant.updated', 'tenant', tenantId, previous, rows[0]);
        return rows[0];
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new Error('That company domain is already in use.');
        throw error;
      }
    });
  }

  static async getEntitlements(tenantId: string) {
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`
        SELECT COALESCE(s.plan_tier,t.plan_tier) AS plan_tier, p.max_users, p.max_api_keys, p.max_documents,
          p.storage_bytes, p.requests_per_minute, p.monthly_messages, p.features,
          s.status AS subscription_status, s.trial_started_at, s.trial_ends_at,
          (SELECT COUNT(*) FROM users u WHERE u.tenant_id = ${tenantId} AND u.is_active) AS current_users,
          (SELECT COUNT(*) FROM api_keys k WHERE k.tenant_id = ${tenantId} AND k.is_active AND k.revoked_at IS NULL) AS current_api_keys,
          (SELECT COUNT(*) FROM documents d WHERE d.tenant_id = ${tenantId}) AS current_documents,
          COALESCE((SELECT SUM(d.file_size_bytes) FROM documents d WHERE d.tenant_id = ${tenantId}), 0) AS current_storage_bytes
        FROM tenants t LEFT JOIN LATERAL (SELECT plan_tier, status, trial_started_at, trial_ends_at FROM tenant_subscriptions WHERE tenant_id=t.id ORDER BY created_at DESC LIMIT 1) s ON TRUE
        JOIN plan_entitlements p ON p.plan_tier=COALESCE(s.plan_tier,t.plan_tier)
        WHERE t.id = ${tenantId}
      `;
      return rows[0];
    });
  }

  static async listMembers(tenantId: string, pagination: PaginationDto) {
    const offset = (pagination.page - 1) * pagination.limit;
    return withTenantContext(tenantId, async (sql) => {
      const rows = await sql`
        SELECT id, email, full_name, role, is_active, deactivated_at, created_at, updated_at,
          COUNT(*) OVER() AS total_count
        FROM users
        WHERE tenant_id = ${tenantId}
          AND (${pagination.search} = '' OR email ILIKE ${`%${pagination.search}%`} OR full_name ILIKE ${`%${pagination.search}%`})
        ORDER BY created_at ASC
        LIMIT ${pagination.limit} OFFSET ${offset}
      `;
      return { members: rows, page: pagination.page, limit: pagination.limit, total: Number(rows[0]?.total_count || 0) };
    });
  }

  static async listInvitations(tenantId: string) {
    return withTenantContext(tenantId, async (sql) => sql`
      SELECT id, email, role, status, invited_by, expires_at, accepted_at, revoked_at, created_at, updated_at
      FROM tenant_invitations WHERE tenant_id = ${tenantId} ORDER BY created_at DESC
    `);
  }

  static async createInvitation(tenantId: string, dto: CreateInvitationDto, context: AuditContext) {
    if (context.actorRole === 'admin' && dto.role === 'admin') {
      throw new Error('Only an owner can invite company administrators.');
    }
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + dto.expires_in_hours * 60 * 60 * 1000);
    const invitation = await withTenantContext(tenantId, async (sql: any) => {
      const limits = await sql`
        SELECT p.max_users,
          (SELECT COUNT(*) FROM users u WHERE u.tenant_id = ${tenantId} AND u.is_active) +
          (SELECT COUNT(*) FROM tenant_invitations i WHERE i.tenant_id = ${tenantId} AND i.status = 'pending' AND i.expires_at > CURRENT_TIMESTAMP) AS reserved_users
        FROM tenants t LEFT JOIN LATERAL (SELECT plan_tier FROM tenant_subscriptions WHERE tenant_id=t.id ORDER BY created_at DESC LIMIT 1) s ON TRUE JOIN plan_entitlements p ON p.plan_tier=COALESCE(s.plan_tier,t.plan_tier) WHERE t.id = ${tenantId}
      `;
      if (!limits[0] || Number(limits[0].reserved_users) >= Number(limits[0].max_users)) {
        throw new Error('The company user limit has been reached.');
      }
      const existing = await getDbClient()`SELECT id FROM get_auth_user_by_email(${dto.email})`;
      if (existing.length) throw new Error('A user with that email already exists.');
      try {
        const rows = await sql`
          INSERT INTO tenant_invitations (tenant_id, email, role, token_hash, invited_by, expires_at)
          VALUES (${tenantId}, ${dto.email}, ${dto.role}, ${tokenHash}, ${context.actorId}, ${expiresAt})
          RETURNING id, email, role, status, expires_at, created_at
        `;
        await this.audit(sql, tenantId, context, 'invitation.created', 'tenant_invitation', rows[0].id, null, rows[0]);
        return { ...rows[0], invitation_token: rawToken };
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new Error('A pending invitation already exists for that email.');
        throw error;
      }
    });
    await EmailService.queue(tenantId, invitation.email, 'invitation', { link: `${process.env.APP_WEB_URL || 'http://localhost:3000'}/accept-invitation?token=${encodeURIComponent(rawToken)}` });
    return invitation;
  }

  static async resendInvitation(tenantId: string, invitationId: string, context: AuditContext) {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    let invitation;
    try {
      invitation = await withTenantContext(tenantId, async (sql: any) => {
        const current = await sql`SELECT id, email, role, status, expires_at FROM tenant_invitations WHERE id = ${invitationId} AND tenant_id = ${tenantId} AND status IN ('pending', 'expired') FOR UPDATE`;
        if (!current.length) throw new Error('Invitation is not available for resend.');
        if (context.actorRole === 'admin' && current[0].role === 'admin') throw new Error('Only an owner can manage administrator invitations.');
        const rows = await sql`
          UPDATE tenant_invitations SET token_hash = ${tokenHash}, status = 'pending',
            expires_at = CURRENT_TIMESTAMP + INTERVAL '72 hours', accepted_at = NULL, revoked_at = NULL,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ${invitationId} AND tenant_id = ${tenantId} AND status IN ('pending', 'expired')
          RETURNING id, email, role, status, expires_at, created_at
        `;
        if (!rows.length) throw new Error('Invitation is not available for resend.');
        await this.audit(sql, tenantId, context, 'invitation.resent', 'tenant_invitation', invitationId, current[0], rows[0]);
        return { ...rows[0], invitation_token: rawToken };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new Error('A pending invitation already exists for that email.');
      throw error;
    }
    await EmailService.queue(tenantId, invitation.email, 'invitation', { link: `${process.env.APP_WEB_URL || 'http://localhost:3000'}/accept-invitation?token=${encodeURIComponent(rawToken)}` });
    return invitation;
  }

  static async revokeInvitation(tenantId: string, invitationId: string, context: AuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const current = await sql`SELECT role FROM tenant_invitations WHERE id = ${invitationId} AND tenant_id = ${tenantId} AND status = 'pending' FOR UPDATE`;
      if (!current.length) throw new Error('Pending invitation was not found.');
      if (context.actorRole === 'admin' && current[0].role === 'admin') throw new Error('Only an owner can manage administrator invitations.');
      const rows = await sql`
        UPDATE tenant_invitations SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${invitationId} AND tenant_id = ${tenantId} AND status = 'pending'
        RETURNING id, email, role, status
      `;
      if (!rows.length) throw new Error('Pending invitation was not found.');
      await this.audit(sql, tenantId, context, 'invitation.revoked', 'tenant_invitation', invitationId, null, rows[0]);
      return rows[0];
    });
  }

  static async acceptInvitation(dto: AcceptInvitationDto) {
    const tokenHash = this.hashToken(dto.token);
    const globalSql = getDbClient();
    const contexts = await globalSql`SELECT * FROM get_invitation_context(${tokenHash})`;
    const invitation = contexts[0];
    if (!invitation || invitation.status !== 'pending' || new Date(invitation.expires_at).getTime() <= Date.now()) {
      throw new Error('Invitation is invalid or expired.');
    }
    const existing = await globalSql`SELECT id FROM get_auth_user_by_email(${invitation.email})`;
    if (existing.length) throw new Error('A user with this email already exists.');
    const passwordHash = await bcrypt.hash(dto.password, 12);
    return withTenantContext(invitation.tenant_id, async (sql: any) => {
      const locked = await sql`
        SELECT id, email, role, expires_at FROM tenant_invitations
        WHERE id = ${invitation.id} AND token_hash = ${tokenHash} AND status = 'pending' FOR UPDATE
      `;
      if (!locked.length || new Date(locked[0].expires_at).getTime() <= Date.now()) throw new Error('Invitation is invalid or expired.');
      const users = await sql`
        INSERT INTO users (tenant_id, email, password_hash, full_name, role, email_verified_at)
        VALUES (${invitation.tenant_id}, ${invitation.email}, ${passwordHash}, ${dto.full_name}, ${invitation.role}, CURRENT_TIMESTAMP)
        RETURNING id, email, full_name, role, is_active, created_at
      `;
      await sql`
        UPDATE tenant_invitations SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${invitation.id}
      `;
      await sql`
        INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, target_type, target_id, new_state)
        VALUES (${invitation.tenant_id}, 'system', ${users[0].id}, 'invitation.accepted', 'user', ${users[0].id}, ${sql.json(users[0])})
      `;
      return users[0];
    });
  }

  static async updateMember(tenantId: string, memberId: string, dto: UpdateMemberDto, context: AuditContext) {
    return withTenantContext(tenantId, async (sql: any) => {
      const rows = await sql`SELECT id, email, full_name, role, is_active FROM users WHERE id = ${memberId} FOR UPDATE`;
      const target = rows[0];
      if (!target) throw new Error('Company member was not found.');
      if (memberId === context.actorId && (dto.is_active === false || (dto.role && dto.role !== target.role))) {
        throw new Error('You cannot deactivate yourself or change your own role.');
      }
      if (dto.role === 'owner' && target.role !== 'owner') {
        throw new Error('Use the ownership transfer workflow to assign a new company owner.');
      }
      if (context.actorRole === 'admin' && (target.role === 'owner' || dto.role === 'owner' || dto.role === 'admin')) {
        throw new Error('Only an owner can manage owners or administrators.');
      }
      if (target.role === 'owner' && (dto.is_active === false || (dto.role && dto.role !== 'owner'))) {
        const owners = await sql`SELECT COUNT(*) AS count FROM users WHERE tenant_id = ${tenantId} AND role = 'owner' AND is_active`;
        if (Number(owners[0].count) <= 1) throw new Error('The final active owner cannot be removed or demoted.');
      }
      const updated = await sql`
        UPDATE users SET role = COALESCE(${dto.role ?? null}, role),
          is_active = COALESCE(${dto.is_active ?? null}, is_active),
          deactivated_at = CASE WHEN ${dto.is_active ?? null} = FALSE THEN CURRENT_TIMESTAMP
            WHEN ${dto.is_active ?? null} = TRUE THEN NULL ELSE deactivated_at END,
          auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${memberId}
        RETURNING id, email, full_name, role, is_active, deactivated_at, created_at, updated_at
      `;
      await sql`UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE user_id = ${memberId} AND revoked_at IS NULL`;
      await this.audit(sql, tenantId, context, 'member.updated', 'user', memberId, target, updated[0]);
      return updated[0];
    });
  }

  static async transferOwnership(tenantId: string, memberId: string, context: AuditContext) {
    if (context.actorRole !== 'owner') throw new Error('Only an owner can transfer company ownership.');
    if (memberId === context.actorId) throw new Error('Choose another active company member as the new owner.');
    return withTenantContext(tenantId, async (sql: any) => {
      const targets = await sql`SELECT id, email, full_name, role, is_active FROM users WHERE id = ${memberId} FOR UPDATE`;
      const target = targets[0];
      if (!target || !target.is_active) throw new Error('The new owner must be an active company member.');
      const actors = await sql`SELECT id, email, full_name, role, is_active FROM users WHERE id = ${context.actorId} FOR UPDATE`;
      if (!actors[0] || actors[0].role !== 'owner' || !actors[0].is_active) throw new Error('Current owner authorization is no longer valid.');
      const updatedTarget = await sql`
        UPDATE users SET role = 'owner', auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${memberId} RETURNING id, email, full_name, role, is_active, updated_at
      `;
      const updatedActor = await sql`
        UPDATE users SET role = 'admin', auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${context.actorId} RETURNING id, email, full_name, role, is_active, updated_at
      `;
      await sql`
        UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
        WHERE user_id IN (${memberId}, ${context.actorId}) AND revoked_at IS NULL
      `;
      await this.audit(sql, tenantId, context, 'ownership.transferred', 'user', memberId,
        { previous_owner: actors[0], target }, { previous_owner: updatedActor[0], new_owner: updatedTarget[0] });
      return { previous_owner: updatedActor[0], new_owner: updatedTarget[0] };
    });
  }
}
