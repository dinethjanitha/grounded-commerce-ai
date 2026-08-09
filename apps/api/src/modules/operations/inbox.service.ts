import { inboxSummaryRowSchema,paginatedInboxResponseSchema,workspaceDetailSchema,withTenantContext,type InboxFilters } from '@ai-saas/shared';
import { decryptConversationValue } from '../conversations/conversation.crypto.js';

type Actor={userId:string;role:string};
const hidden=()=>{throw Object.assign(new Error('INBOX_CONVERSATION_NOT_FOUND'),{statusCode:404});};
const iso=(value:any)=>value?new Date(value).toISOString():null;
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
function decode(value?:string){if(!value)return null;try{const parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));if(typeof parsed?.score!=='number'||typeof parsed?.id!=='string')throw new Error();return parsed as{score:number;id:string};}catch{throw Object.assign(new Error('INVALID_INBOX_CURSOR'),{statusCode:400});}}
function customerStatus(row:any){if(row.lifecycle_status==='resolved'||row.lifecycle_status==='archived')return{state:'resolved',message:'This conversation is closed.',ai_responses_suppressed:true};if(row.handling_mode==='human_takeover')return{state:'human_active',message:'A team member is handling this conversation.',ai_responses_suppressed:true};if(['handoff_requested','queued','assigned'].includes(row.takeover_state))return{state:'waiting_for_team',message:'This conversation is waiting for the team.',ai_responses_suppressed:false};return{state:'ai_active',message:'AI assistance is active.',ai_responses_suppressed:false};}

export class InboxService{
  private static async context(sql:any,tenantId:string,actor:Actor){const [profile]=await sql`SELECT id FROM agent_operational_profiles WHERE tenant_id=${tenantId} AND user_id=${actor.userId}`;return{profileId:profile?.id||null,privileged:actor.role==='owner'||actor.role==='admin',viewer:actor.role==='viewer'};}
  static async authorize(tenantId:string,conversationId:string,actor:Actor,transcript=false){return withTenantContext(tenantId,async(sql:any)=>{const ctx=await this.context(sql,tenantId,actor);const [row]=await sql`SELECT c.id,c.queue_id,c.created_by_user_id,
    EXISTS(SELECT 1 FROM conversation_assignments a WHERE a.tenant_id=c.tenant_id AND a.conversation_id=c.id AND a.agent_profile_id=${ctx.profileId} AND (a.status='accepted' OR (a.status='offered' AND a.lease_expires_at>CURRENT_TIMESTAMP))) AS direct_access,
    EXISTS(SELECT 1 FROM queue_agent_eligibility e WHERE e.tenant_id=c.tenant_id AND e.queue_id=c.queue_id AND e.agent_profile_id=${ctx.profileId} AND e.is_active) AS queue_eligible
    FROM conversations c WHERE c.tenant_id=${tenantId} AND c.id=${conversationId} AND c.deletion_requested_at IS NULL`;
    if(!row)hidden();const ownPlayground=row.created_by_user_id===actor.userId;
    const full=ctx.privileged||row.direct_access||ownPlayground;if(transcript&&(!full||ctx.viewer))hidden();if(!full&&!ctx.viewer&&!row.queue_eligible)hidden();return{full,metadataOnly:!full,viewer:ctx.viewer,profileId:ctx.profileId,queueEligible:Boolean(row.queue_eligible)};});}

  static async authorizeRealtime(tenantId:string,conversationId:string,actor:Actor){return withTenantContext(tenantId,async(sql:any)=>{const ctx=await this.context(sql,tenantId,actor);const [row]=await sql`SELECT c.id,
    EXISTS(SELECT 1 FROM conversation_assignments a WHERE a.tenant_id=c.tenant_id AND a.conversation_id=c.id AND a.agent_profile_id=${ctx.profileId} AND (a.status='accepted' OR (a.status='offered' AND a.lease_expires_at>CURRENT_TIMESTAMP))) direct_access,
    EXISTS(SELECT 1 FROM conversation_assignments a WHERE a.tenant_id=c.tenant_id AND a.conversation_id=c.id AND (a.status='accepted' OR (a.status='offered' AND a.lease_expires_at>CURRENT_TIMESTAMP))) assigned,
    EXISTS(SELECT 1 FROM queue_agent_eligibility e WHERE e.tenant_id=c.tenant_id AND e.queue_id=c.queue_id AND e.agent_profile_id=${ctx.profileId} AND e.is_active) queue_eligible
    FROM conversations c WHERE c.tenant_id=${tenantId} AND c.id=${conversationId} AND c.deletion_requested_at IS NULL`;
    if(!row)hidden();if(ctx.privileged)return{scope:'full' as const};if(ctx.viewer)return{scope:'viewer' as const};if(row.direct_access)return{scope:'full' as const};if(row.queue_eligible&&!row.assigned)return{scope:'queue_redacted' as const};hidden();});}

  static async list(tenantId:string,actor:Actor,input:InboxFilters){const cursor=decode(input.cursor);return withTenantContext(tenantId,async(sql:any)=>{const ctx=await this.context(sql,tenantId,actor);const profileId=ctx.profileId;
    const view= input.view;
    const rows=await sql`WITH inbox AS (
      SELECT c.*,cc.display_name,q.name AS queue_name,a.id AS assignment_id,a.status AS assignment_status,a.agent_profile_id,
        au.full_name AS assignee_name,h.reason_code,cas.last_intent,cas.sales_stage,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color) ORDER BY t.normalized_name) FROM conversation_tag_links l JOIN conversation_tags t ON t.tenant_id=l.tenant_id AND t.id=l.tag_id WHERE l.tenant_id=c.tenant_id AND l.conversation_id=c.id),'[]'::jsonb) tags,
        EXISTS(SELECT 1 FROM queue_agent_eligibility qe WHERE qe.tenant_id=c.tenant_id AND qe.queue_id=c.queue_id AND qe.agent_profile_id=${profileId} AND qe.is_active) queue_eligible,
        (a.agent_profile_id=${profileId} AND (a.status='accepted' OR (a.status='offered' AND a.lease_expires_at>CURRENT_TIMESTAMP))) direct_access,
        CASE ${input.sort}
          WHEN 'priority' THEN CASE c.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'normal' THEN 2 ELSE 1 END
          WHEN 'deadline' THEN -EXTRACT(EPOCH FROM COALESCE(c.deadline_at,'9999-12-31'::timestamptz))
          WHEN 'wait_time' THEN -EXTRACT(EPOCH FROM COALESCE(c.queue_entered_at,'9999-12-31'::timestamptz))
          WHEN 'last_message' THEN EXTRACT(EPOCH FROM COALESCE(c.last_message_at,c.created_at))
          ELSE EXTRACT(EPOCH FROM c.created_at) END * CASE WHEN ${input.order}='desc' THEN 1 ELSE -1 END AS score
      FROM conversations c JOIN conversation_customers cc ON cc.tenant_id=c.tenant_id AND cc.id=c.customer_id
      LEFT JOIN conversation_queues q ON q.tenant_id=c.tenant_id AND q.id=c.queue_id
      LEFT JOIN conversation_assignments a ON a.tenant_id=c.tenant_id AND a.conversation_id=c.id AND (a.status='accepted' OR (a.status='offered' AND a.lease_expires_at>CURRENT_TIMESTAMP))
      LEFT JOIN agent_operational_profiles ap ON ap.tenant_id=a.tenant_id AND ap.id=a.agent_profile_id LEFT JOIN users au ON au.tenant_id=ap.tenant_id AND au.id=ap.user_id
      LEFT JOIN handoff_requests h ON h.tenant_id=c.tenant_id AND h.conversation_id=c.id AND h.status IN ('requested','queued','assigned')
      LEFT JOIN conversation_agent_states cas ON cas.tenant_id=c.tenant_id AND cas.conversation_id=c.id
      WHERE c.tenant_id=${tenantId} AND c.deletion_requested_at IS NULL
        AND (${input.assignee||null}::uuid[] IS NULL OR a.agent_profile_id=ANY(${input.assignee||null}::uuid[]))
        AND (${input.queue||null}::uuid[] IS NULL OR c.queue_id=ANY(${input.queue||null}::uuid[]))
        AND (${input.priority||null}::text[] IS NULL OR c.priority=ANY(${input.priority||null}::text[]))
        AND (${input.channel||null}::text[] IS NULL OR c.channel=ANY(${input.channel||null}::text[]))
        AND (${input.locale||null}::text[] IS NULL OR c.locale=ANY(${input.locale||null}::text[]))
        AND (${input.intent||null}::text[] IS NULL OR cas.last_intent=ANY(${input.intent||null}::text[]))
        AND (${input.sales_stage||null}::text[] IS NULL OR cas.sales_stage=ANY(${input.sales_stage||null}::text[]))
        AND (${input.handoff_reason||null}::text[] IS NULL OR h.reason_code=ANY(${input.handoff_reason||null}::text[]))
        AND (${input.lifecycle||null}::text[] IS NULL OR c.lifecycle_status=ANY(${input.lifecycle||null}::text[]))
        AND (${input.takeover_state||null}::text[] IS NULL OR c.takeover_state=ANY(${input.takeover_state||null}::text[]))
        AND (${input.handling_mode||null}::text[] IS NULL OR c.handling_mode=ANY(${input.handling_mode||null}::text[]))
        AND (${input.minimum_wait_seconds??null}::integer IS NULL OR c.queue_entered_at<=CURRENT_TIMESTAMP-(${input.minimum_wait_seconds??null}*interval '1 second'))
        AND (${input.snoozed||null}::text IS NULL OR (${input.snoozed||null}='yes' AND c.snoozed_until>CURRENT_TIMESTAMP) OR (${input.snoozed||null}='no' AND (c.snoozed_until IS NULL OR c.snoozed_until<=CURRENT_TIMESTAMP)))
        AND (${input.customer||null}::text IS NULL OR cc.display_name ILIKE '%'||${input.customer||null}||'%')
        AND (${input.from||null}::timestamptz IS NULL OR c.created_at>=${input.from||null}) AND (${input.to||null}::timestamptz IS NULL OR c.created_at<=${input.to||null})
        AND (${input.tag||null}::uuid[] IS NULL OR EXISTS(SELECT 1 FROM conversation_tag_links fl WHERE fl.tenant_id=c.tenant_id AND fl.conversation_id=c.id AND fl.tag_id=ANY(${input.tag||null}::uuid[])))
    ) SELECT * FROM inbox WHERE
      (${ctx.privileged||ctx.viewer} OR direct_access OR queue_eligible)
      AND (CASE ${view}
        WHEN 'assigned_to_me' THEN assignment_status='accepted' AND agent_profile_id=${profileId}
        WHEN 'offered_to_me' THEN assignment_status='offered' AND agent_profile_id=${profileId}
        WHEN 'unassigned' THEN lifecycle_status='open' AND takeover_state IN ('handoff_requested','queued') AND assignment_id IS NULL
        WHEN 'waiting' THEN lifecycle_status='open' AND takeover_state IN ('handoff_requested','queued','assigned')
        WHEN 'active' THEN assignment_status='accepted' AND handling_mode='human_takeover' AND (snoozed_until IS NULL OR snoozed_until<=CURRENT_TIMESTAMP)
        WHEN 'snoozed' THEN assignment_status='accepted' AND snoozed_until>CURRENT_TIMESTAMP
        WHEN 'resolved' THEN lifecycle_status='resolved'
        WHEN 'archived' THEN lifecycle_status='archived' ELSE FALSE END)
      AND (${cursor?.score??null}::double precision IS NULL OR score<${cursor?.score??null} OR (score=${cursor?.score??null} AND id<${cursor?.id??null}::uuid))
      ORDER BY score DESC,id DESC LIMIT ${input.limit+1}`;
    const visible=rows.slice(0,input.limit);const items=visible.map((r:any)=>this.mapRow(r,ctx.privileged||r.direct_access,ctx.viewer));
    return paginatedInboxResponseSchema.parse({items,next_cursor:rows.length>input.limit?encode({score:Number(visible.at(-1).score),id:visible.at(-1).id}):null});});}

  private static mapRow(r:any,full:boolean,viewer=false){return inboxSummaryRowSchema.parse({conversation_id:r.id,customer:{display_name:full&&!viewer?(r.display_name||'Customer'):'Customer',locale:r.locale,redacted:!full||viewer},channel:r.channel,locale:r.locale,lifecycle_status:r.lifecycle_status,takeover_state:r.takeover_state,handling_mode:r.handling_mode,queue:r.queue_id?{id:r.queue_id,name:r.queue_name}:null,priority:r.priority,assignment_id:full?r.assignment_id:null,assignment_status:full?r.assignment_status:null,assignee:full&&r.agent_profile_id?{agent_profile_id:r.agent_profile_id,display_name:r.assignee_name||'Team member'}:null,handoff_reason:full?r.reason_code:null,intent:full?r.last_intent:null,sales_stage:full?r.sales_stage:null,queue_entered_at:iso(r.queue_entered_at),deadline_at:iso(r.deadline_at),wait_seconds:r.queue_entered_at?Math.max(0,Math.floor((Date.now()-new Date(r.queue_entered_at).getTime())/1000)):0,last_message_at:iso(r.last_message_at),created_at:iso(r.created_at),tags:full&&!viewer?r.tags||[]:[],snoozed_until:iso(r.snoozed_until),metadata_only:!full||viewer});}

  static async workspace(tenantId:string,conversationId:string,actor:Actor){const access=await this.authorize(tenantId,conversationId,actor);return withTenantContext(tenantId,async(sql:any)=>{const [r]=await sql`SELECT c.*,cc.display_name,q.name queue_name,a.id assignment_id,a.status assignment_status,a.agent_profile_id,u.full_name assignee_name,h.reason_code,cas.last_intent,cas.sales_stage,cas.next_action,cas.customer_context_ciphertext,cas.encryption_version AS context_encryption_version,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color) ORDER BY t.normalized_name) FROM conversation_tag_links l JOIN conversation_tags t ON t.tenant_id=l.tenant_id AND t.id=l.tag_id WHERE l.tenant_id=c.tenant_id AND l.conversation_id=c.id),'[]'::jsonb) tags
      FROM conversations c JOIN conversation_customers cc ON cc.tenant_id=c.tenant_id AND cc.id=c.customer_id LEFT JOIN conversation_queues q ON q.tenant_id=c.tenant_id AND q.id=c.queue_id
      LEFT JOIN conversation_assignments a ON a.tenant_id=c.tenant_id AND a.conversation_id=c.id AND (a.status='accepted' OR (a.status='offered' AND a.lease_expires_at>CURRENT_TIMESTAMP)) LEFT JOIN agent_operational_profiles ap ON ap.tenant_id=a.tenant_id AND ap.id=a.agent_profile_id LEFT JOIN users u ON u.tenant_id=ap.tenant_id AND u.id=ap.user_id
      LEFT JOIN handoff_requests h ON h.tenant_id=c.tenant_id AND h.conversation_id=c.id AND h.status IN ('requested','queued','assigned') LEFT JOIN conversation_agent_states cas ON cas.tenant_id=c.tenant_id AND cas.conversation_id=c.id WHERE c.tenant_id=${tenantId} AND c.id=${conversationId}`;if(!r)hidden();
    const assignments=access.full?await sql`SELECT a.*,q.name queue_name,u.full_name assignee_name FROM conversation_assignments a JOIN conversation_queues q ON q.tenant_id=a.tenant_id AND q.id=a.queue_id JOIN agent_operational_profiles ap ON ap.tenant_id=a.tenant_id AND ap.id=a.agent_profile_id JOIN users u ON u.tenant_id=ap.tenant_id AND u.id=ap.user_id WHERE a.tenant_id=${tenantId} AND a.conversation_id=${conversationId} ORDER BY a.offered_at DESC LIMIT 100`:[];
    const handoffs=access.full?await sql`SELECT h.*,q.name queue_name FROM handoff_requests h JOIN conversation_queues q ON q.tenant_id=h.tenant_id AND q.id=h.queue_id WHERE h.tenant_id=${tenantId} AND h.conversation_id=${conversationId} ORDER BY h.requested_at DESC LIMIT 100`:[];
    const [summary]=access.full?await sql`SELECT * FROM conversation_summaries WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} ORDER BY covered_through_sequence DESC LIMIT 1`:[];
    const notes=access.full&&!access.viewer?await sql`SELECT n.id,n.ciphertext,n.encryption_version,n.created_at,u.full_name author_name FROM conversation_internal_notes n LEFT JOIN users u ON u.tenant_id=n.tenant_id AND u.id=n.author_id WHERE n.tenant_id=${tenantId} AND n.conversation_id=${conversationId} ORDER BY n.created_at DESC LIMIT 100`:[];
    const mappedAssignments=assignments.map((a:any)=>({id:a.id,queue_name:a.queue_name,assignee_name:a.assignee_name,status:a.status,offered_at:iso(a.offered_at),accepted_at:iso(a.accepted_at),ended_at:iso(a.declined_at||a.released_at||a.transferred_at||a.expired_at)}));
    let collected:Record<string,unknown>={};if(access.full&&r.customer_context_ciphertext){try{collected=JSON.parse(decryptConversationValue(r.customer_context_ciphertext,r.context_encryption_version));}catch{collected={};}}
    const ownsAssignment=Boolean(access.profileId&&r.agent_profile_id===access.profileId);const transferPending=await sql`SELECT 1 FROM conversation_transfer_intents WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} AND status='pending'`;
    return workspaceDetailSchema.parse({conversation:this.mapRow(r,access.full,access.viewer),customer_status:customerStatus(r),current_assignment:mappedAssignments.find((a:any)=>a.status==='accepted'||a.status==='offered')||null,assignments:mappedAssignments,handoffs:handoffs.map((h:any)=>({id:h.id,queue_name:h.queue_name,status:h.status,reason_code:h.reason_code,requested_at:iso(h.requested_at),deadline_at:iso(h.deadline_at)})),rolling_summary:summary?JSON.parse(decryptConversationValue(summary.summary_ciphertext,summary.encryption_version)):null,handback_summary:access.full&&r.handback_memory_ciphertext?decryptConversationValue(r.handback_memory_ciphertext,r.handback_memory_encryption_version):null,next_action:access.full?r.next_action:null,collected_details:collected,notes:notes.map((n:any)=>({id:n.id,content:decryptConversationValue(n.ciphertext,n.encryption_version),author_name:n.author_name||null,created_at:iso(n.created_at)})),diagnostics:{generation_status:r.generation_status,state_version:Number(r.takeover_state_version),retention_expires_at:iso(r.retention_expires_at),deletion_requested_at:iso(r.deletion_requested_at)},permissions:{transcript:access.full&&!access.viewer,notes:access.full&&!access.viewer,mutate:access.full&&!access.viewer,offer_actions:ownsAssignment&&r.assignment_status==='offered',claim:access.queueEligible&&!r.assignment_id&&r.lifecycle_status==='open'&&['handoff_requested','queued'].includes(r.takeover_state),human_reply:ownsAssignment&&r.assignment_status==='accepted'&&r.lifecycle_status==='open'&&r.handling_mode==='human_takeover'&&(!r.snoozed_until||new Date(r.snoozed_until)<=new Date())&&!transferPending.length,supervisor:access.full&&!access.viewer&&actor.role!=='agent'}});});}
}
