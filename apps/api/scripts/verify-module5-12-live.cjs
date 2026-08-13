const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
if (!process.env.CONVERSATION_ENCRYPTION_KEY) process.env.CONVERSATION_ENCRYPTION_KEY = 'module-5-12-acceptance-key-32';

const { buildGroundedContract, closeDbClient } = require('@ai-saas/shared');
const { OperationalAnalyticsService } = require('../dist/modules/analytics/operational-analytics.service.js');
const { ConversationCache } = require('../dist/modules/conversations/conversation.cache.js');
const { ConversationContextService } = require('../dist/modules/conversations/conversation.context.js');
const { ConversationService } = require('../dist/modules/conversations/conversation.service.js');
const { DeterministicGenerationProvider } = require('../dist/modules/generation/generation.provider.js');
const { FlowOperationRegistry } = require('../dist/modules/flow/flow-operation-registry.js');
const { HandoffService } = require('../dist/modules/operations/handoff.service.js');
const { HumanMessageService } = require('../dist/modules/operations/human-message.service.js');
const { OperationsService } = require('../dist/modules/operations/operations.service.js');
const { TakeoverStateMachineService } = require('../dist/modules/operations/takeover-state-machine.service.js');
const { WidgetService } = require('../dist/modules/widget/widget.service.js');

const id = () => crypto.randomUUID();
const actor = (user, role = user.role || 'agent') => ({ userId: user.id, role, requestId: id() });
const flowContext = (tenant, user, role = user.role) => ({ tenantId: tenant.id, userId: user.id, role, requestId: id() });

async function cleanup(db, tenantIds) {
  if (!tenantIds.length) return;
  await db`SET session_replication_role='replica'`;
  try {
    const tables = await db`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='tenant_id' AND NOT a.attisdropped
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname<>'tenants'`;
    for (const table of tables) {
      const name = String(table.relname).replaceAll('"', '""');
      await db.unsafe(`DELETE FROM "${name}" WHERE tenant_id=ANY($1::uuid[])`, [tenantIds]);
    }
    await db`DELETE FROM tenants WHERE id=ANY(${tenantIds}::uuid[])`;
  } finally {
    await db`SET session_replication_role='origin'`;
  }
}

async function main() {
  const db = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const tenantIds = [];
  try {
    const suffix = crypto.randomBytes(6).toString('hex');
    const [tenant] = await db`INSERT INTO tenants(name,domain,monthly_message_quota)
      VALUES (${`Acceptance ${suffix}`},${`acceptance-${suffix}.test`},1000) RETURNING id,name`;
    const [foreignTenant] = await db`INSERT INTO tenants(name,domain,monthly_message_quota)
      VALUES (${`Foreign ${suffix}`},${`acceptance-foreign-${suffix}.test`},100) RETURNING id`;
    tenantIds.push(tenant.id, foreignTenant.id);

    const [owner] = await db`INSERT INTO users(tenant_id,email,password_hash,full_name,role) VALUES
      (${tenant.id},${`owner-${suffix}@test.local`},'hash','Owner','owner') RETURNING id,role`;
    const [admin] = await db`INSERT INTO users(tenant_id,email,password_hash,full_name,role) VALUES
      (${tenant.id},${`admin-${suffix}@test.local`},'hash','Admin','admin') RETURNING id,role`;
    const [viewer] = await db`INSERT INTO users(tenant_id,email,password_hash,full_name,role) VALUES
      (${tenant.id},${`viewer-${suffix}@test.local`},'hash','Viewer','viewer') RETURNING id,role`;
    const agents = [];
    for (const label of ['one','two','away','offline','stale','busy','inactive']) {
      const [user] = await db`INSERT INTO users(tenant_id,email,password_hash,full_name,role,is_active) VALUES
        (${tenant.id},${`agent-${label}-${suffix}@test.local`},'hash',${`Agent ${label}`},'agent',${label !== 'inactive'}) RETURNING id,role`;
      agents.push(user);
    }
    const [foreignOwner] = await db`INSERT INTO users(tenant_id,email,password_hash,full_name,role) VALUES
      (${foreignTenant.id},${`owner-foreign-${suffix}@test.local`},'hash','Foreign Owner','owner') RETURNING id,role`;

    const profileConfig = [
      ['offline',1,0,'CURRENT_TIMESTAMP'], ['offline',3,0,'CURRENT_TIMESTAMP'], ['away',2,0,'CURRENT_TIMESTAMP'],
      ['offline',2,0,'CURRENT_TIMESTAMP'], ['available',2,0,"CURRENT_TIMESTAMP-INTERVAL '10 minutes'"],
      ['available',1,1,'CURRENT_TIMESTAMP'], ['available',2,0,'CURRENT_TIMESTAMP'],
    ];
    const profiles = [];
    for (let index = 0; index < agents.length; index++) {
      const [presence, capacity, active, heartbeat] = profileConfig[index];
      const [profile] = await db.unsafe(`INSERT INTO agent_operational_profiles
        (tenant_id,user_id,configured_presence,assignment_enabled,supported_languages,supported_channels,skills,max_concurrent_conversations,active_conversations,heartbeat_at)
        VALUES ($1,$2,$3,TRUE,ARRAY['en'],ARRAY['playground','web'],ARRAY['support','travel'],$4,$5,${heartbeat}) RETURNING id`,
        [tenant.id, agents[index].id, presence, capacity, active]);
      profiles.push(profile);
    }

    const [autoQueue] = await db`INSERT INTO conversation_queues
      (tenant_id,name,supported_channels,supported_languages,required_skills,preferred_skills,routing_strategy_config,sla_target_seconds,created_by,updated_by)
      VALUES (${tenant.id},'Automatic',ARRAY['playground','web'],ARRAY['en'],ARRAY['support'],ARRAY['travel'],${db.json({strategy:'least_loaded'})},300,${owner.id},${owner.id}) RETURNING id`;
    const [manualQueue] = await db`INSERT INTO conversation_queues
      (tenant_id,name,supported_channels,supported_languages,routing_strategy_config,sla_target_seconds,created_by,updated_by)
      VALUES (${tenant.id},'Manual',ARRAY['playground'],ARRAY['en'],${db.json({strategy:'manual'})},600,${owner.id},${owner.id}) RETURNING id`;
    for (const profile of profiles) await db`INSERT INTO queue_agent_eligibility(tenant_id,queue_id,agent_profile_id,created_by,updated_by)
      VALUES (${tenant.id},${autoQueue.id},${profile.id},${owner.id},${owner.id})`;
    await db`INSERT INTO queue_agent_eligibility(tenant_id,queue_id,agent_profile_id,created_by,updated_by)
      VALUES (${tenant.id},${manualQueue.id},${profiles[0].id},${owner.id},${owner.id})`;

    await HandoffService.updatePolicy(tenant.id, admin.id, { default_queue_id: autoQueue.id });
    const [knowledge] = await db`INSERT INTO knowledge_items
      (tenant_id,kind,title,status,current_version,published_version,published_at,created_by,updated_by)
      VALUES (${tenant.id},'policy','Travel support policy','published',1,1,CURRENT_TIMESTAMP,${owner.id},${owner.id}) RETURNING id`;
    const [revision] = await db`INSERT INTO knowledge_item_versions
      (tenant_id,knowledge_item_id,version,title,content,created_by)
      VALUES (${tenant.id},${knowledge.id},1,'Travel support policy','Travel plan changes are supported for thirty days.',${owner.id}) RETURNING id`;
    const prepareKnowledge = async (tenantId, input) => buildGroundedContract({
      query: input.query, channel: input.channel, locale: input.locale, brandName: input.brandName, tenantId,
      conversationContext: input.conversationContext,
      evidence: [{ tenant_id: tenantId, knowledge_item_id: knowledge.id, revision_id: revision.id, chunk_id: 'travel-policy-v1',
        chunk_type: 'policy', title: 'Travel support policy', content: 'Travel plan changes are supported for thirty days.', lifecycle_status: 'published' }],
    });

    const conversation = await ConversationService.create(tenant.id, actor(owner), { channel:'playground', locale:'en', title:'Acceptance lifecycle' });
    const provider = new DeterministicGenerationProvider();
    await ConversationService.send(tenant.id, conversation.id, actor(owner), { operation_id:id(), content:'Hello' }, { provider, prepare:prepareKnowledge });
    await ConversationService.send(tenant.id, conversation.id, actor(owner), { operation_id:id(), content:'What is the travel change policy?' }, { provider, prepare:prepareKnowledge });
    const [usage] = await db`SELECT count(*)::int count,count(*) FILTER (WHERE request_ledger_id IS NOT NULL)::int attributed
      FROM usage_logs WHERE tenant_id=${tenant.id}`;
    assert(Number(usage.count) >= 2 && Number(usage.attributed) === Number(usage.count));

    const ownerCtx = flowContext(tenant, owner);
    const unavailable = await FlowOperationRegistry.execute('handoff.check_availability', { conversation_id:conversation.id, operation_id:id() }, ownerCtx);
    assert.equal(unavailable.status, 'completed');
    assert.equal(unavailable.output.available, false);
    assert.equal(unavailable.output.eligible_agent_count, 0);
    const requestOp = id();
    const requested = await FlowOperationRegistry.execute('handoff.request', { conversation_id:conversation.id, operation_id:requestOp, trigger:'explicit_request' }, ownerCtx);
    assert.equal(requested.status, 'completed');
    assert.equal(requested.output.requested, true);
    assert.match(requested.output.customer_safe_message, /queue|not currently available/i);
    const replay = await FlowOperationRegistry.execute('handoff.request', { conversation_id:conversation.id, operation_id:requestOp, trigger:'explicit_request' }, ownerCtx);
    assert.equal(replay.output.request_id, requested.output.request_id);
    const waiting = await FlowOperationRegistry.execute('handoff.wait_in_queue', { conversation_id:conversation.id, operation_id:id() }, flowContext(tenant, viewer));
    assert.equal(waiting.status, 'completed');
    assert.equal(waiting.output.non_blocking, true);

    await db`UPDATE agent_operational_profiles SET configured_presence='available',heartbeat_at=CURRENT_TIMESTAMP
      WHERE tenant_id=${tenant.id} AND id IN (${profiles[0].id},${profiles[1].id})`;
    const routed = await FlowOperationRegistry.execute('handoff.route_to_queue', { conversation_id:conversation.id, operation_id:id() }, ownerCtx);
    assert.equal(routed.status, 'completed');
    assert.equal(routed.output.status, 'offered');
    const selectedIndex = routed.output.agent_profile_id === profiles[0].id ? 0 : 1;
    const otherIndex = selectedIndex === 0 ? 1 : 0;
    const takeoverInput = { assignment_id:routed.output.assignment_id, operation_id:id() };
    const attempts = await Promise.all([
      FlowOperationRegistry.execute('handoff.human_takeover', takeoverInput, flowContext(tenant, agents[selectedIndex])),
      FlowOperationRegistry.execute('handoff.human_takeover', { ...takeoverInput, operation_id:id() }, flowContext(tenant, agents[otherIndex])),
    ]);
    assert.equal(attempts.filter(result => result.status === 'completed').length, 1);
    const [activeAssignment] = await db`SELECT count(*)::int count FROM conversation_assignments
      WHERE tenant_id=${tenant.id} AND conversation_id=${conversation.id} AND status='accepted'`;
    assert.equal(Number(activeAssignment.count), 1);
    const [selectedWorkload] = await db`SELECT active_conversations FROM agent_operational_profiles WHERE id=${routed.output.agent_profile_id}`;
    assert.equal(Number(selectedWorkload.active_conversations), 1);

    let providerCalls = 0;
    const suppressed = await ConversationService.send(tenant.id, conversation.id, actor(owner), { operation_id:id(), content:'I am still here.' }, {
      provider:{ generate:async () => { providerCalls++; throw new Error('provider must remain suppressed'); } },
      prepare:async () => { throw new Error('retrieval must remain suppressed'); },
    });
    assert.equal(suppressed.conversation.handling_mode, 'human_takeover');
    assert(suppressed.messages.some(message => message.role === 'customer' && message.content === 'I am still here.'));
    assert.equal(providerCalls, 0);
    const humanText = '<script>alert(1)</script> Your travel request is ready.';
    const human = await HumanMessageService.send(tenant.id, conversation.id, actor(agents[selectedIndex]), { operation_id:id(), content:humanText });
    assert.equal(human.delivery.state, 'delivered');
    const [storedHuman] = await db`SELECT content,encryption_version FROM messages WHERE id=${human.message.id}`;
    assert.notEqual(storedHuman.content, humanText);
    assert.equal(Number(storedHuman.encryption_version), 1);

    await OperationsService.addNote(tenant.id, conversation.id, owner.id, { content:'INTERNAL_SECRET_M5_12' });
    const transferred = await TakeoverStateMachineService.transfer(tenant.id, conversation.id, actor(agents[selectedIndex]), {
      operation_id:id(), target_queue_id:autoQueue.id, target_agent_profile_id:profiles[otherIndex].id,
    });
    assert.equal(transferred.assigned_agent_profile_id, profiles[otherIndex].id);
    await assert.rejects(() => HumanMessageService.send(tenant.id, conversation.id, actor(agents[selectedIndex]), { operation_id:id(), content:'old owner reply' }), /ASSIGNMENT_NOT_OWNED/);
    await TakeoverStateMachineService.snooze(tenant.id, conversation.id, actor(agents[otherIndex]), { operation_id:id(), snoozed_until:new Date(Date.now()+60_000) });
    await TakeoverStateMachineService.resume(tenant.id, conversation.id, actor(agents[otherIndex]), { operation_id:id() });
    const resolved = await TakeoverStateMachineService.resolve(tenant.id, conversation.id, actor(agents[otherIndex]), { operation_id:id() });
    assert.equal(resolved.lifecycle_status, 'resolved');
    const reopened = await TakeoverStateMachineService.reopen(tenant.id, conversation.id, actor(owner), { operation_id:id() });
    assert.equal(reopened.assignment_id, null);

    const laterRequest = await FlowOperationRegistry.execute('handoff.request', { conversation_id:conversation.id, operation_id:id(), trigger:'complaint' }, ownerCtx);
    assert.equal(laterRequest.status, 'completed');
    const laterRoute = await FlowOperationRegistry.execute('handoff.route_to_queue', { conversation_id:conversation.id, operation_id:id() }, ownerCtx);
    assert.equal(laterRoute.output.status, 'offered');
    const laterIndex = laterRoute.output.agent_profile_id === profiles[0].id ? 0 : 1;
    const laterAccept = await FlowOperationRegistry.execute('handoff.human_takeover', { assignment_id:laterRoute.output.assignment_id, operation_id:id() }, flowContext(tenant, agents[laterIndex]));
    assert.equal(laterAccept.status, 'completed');
    const handback = await FlowOperationRegistry.execute('handoff.return_to_ai', {
      conversation_id:conversation.id, operation_id:id(), summary:'Customer prefers concise travel policy answers.'
    }, flowContext(tenant, agents[laterIndex]));
    assert.equal(handback.status, 'completed');
    assert.equal(handback.output.takeover_state, 'bot_active');
    const context = await ConversationContextService.build(tenant.id, conversation.id, 999999);
    assert.match(context.handback_memory, /concise travel policy/i);
    assert(!JSON.stringify(context).includes('INTERNAL_SECRET_M5_12'));
    let freshRetrieval = 0;
    await ConversationService.send(tenant.id, conversation.id, actor(owner), { operation_id:id(), content:'What is the current price and availability of the travel product?' }, {
      provider, prepare:async (...args) => { freshRetrieval++; return prepareKnowledge(...args); },
    });
    assert.equal(freshRetrieval, 1);

    const widget=await WidgetService.create(tenant.id,{label:'Acceptance widget',allowed_origins:['https://acceptance.example.test']},{actorId:owner.id,actorRole:'owner'});
    const boot=await WidgetService.bootstrap(widget.publishable_key,'https://acceptance.example.test',id());
    const widgetSession=await WidgetService.resolveSession(boot.session_token,'https://acceptance.example.test');
    const webConversation=(await WidgetService.startConversation({tenantId:tenant.id,customerId:widgetSession.customer_id,identityId:widgetSession.identity_id},id(),'en')).conversation;
    const webRequest=await HandoffService.request(tenant.id,{conversationId:webConversation.id,operationId:id(),triggerType:'explicit_request',reasonCode:'CUSTOMER_REQUESTED_HANDOFF',actor:{type:'customer'}});
    assert.equal(webRequest.requested,true);
    const webRoute=await FlowOperationRegistry.execute('handoff.route_to_queue',{conversation_id:webConversation.id,operation_id:id()},ownerCtx);
    assert.equal(webRoute.output.status,'offered');
    const webAgentIndex=webRoute.output.agent_profile_id===profiles[0].id?0:1;
    await FlowOperationRegistry.execute('handoff.human_takeover',{assignment_id:webRoute.output.assignment_id,operation_id:id()},flowContext(tenant,agents[webAgentIndex]));
    const webReply=await HumanMessageService.send(tenant.id,webConversation.id,actor(agents[webAgentIndex]),{operation_id:id(),content:'This reply is delivered through the web widget history.'});
    assert.equal(webReply.delivery.state,'delivered');
    assert.match(webReply.delivery.provider_message_id,/^web:/);
    const customerHistory=await ConversationService.customerMessages(tenant.id,webConversation.id,{limit:50});
    assert(customerHistory.messages.some(message=>message.id===webReply.message.id&&message.role==='human'));
    await TakeoverStateMachineService.returnToAi(tenant.id,webConversation.id,actor(agents[webAgentIndex]),{operation_id:id(),summary:'Web delivery acceptance completed.'});

    const denied = await FlowOperationRegistry.execute('handoff.assign_agent', {
      conversation_id:conversation.id, operation_id:id(), target_agent_profile_id:profiles[0].id, audit_reason:'Viewer cannot assign an agent.'
    }, flowContext(tenant, viewer));
    assert.equal(denied.error_code, 'NOT_AUTHORIZED');
    const concealed = await FlowOperationRegistry.execute('handoff.wait_in_queue', { conversation_id:conversation.id, operation_id:id() }, flowContext(foreignTenant, foreignOwner));
    assert.equal(concealed.error_code, 'NOT_FOUND');

    const range = { from:new Date(Date.now()-86_400_000), to:new Date(Date.now()+60_000), timezone:'UTC' };
    const analytics = await OperationalAnalyticsService.overview(tenant.id, range, { userId:owner.id, role:'owner' });
    assert(analytics.episodes.total >= 2);
    assert(analytics.takeover.accepted_assignment_count >= 2);
    assert.equal(typeof analytics.cost.actual_usd, 'string');
    assert.equal((await OperationalAnalyticsService.health(tenant.id)).authoritative, 'postgresql');

    const [beforePurge] = await db`SELECT count(*)::int count FROM conversation_operational_events WHERE tenant_id=${tenant.id} AND conversation_id=${conversation.id}`;
    assert(Number(beforePurge.count) > 0);
    await ConversationService.requestDeletion(tenant.id, conversation.id, actor(owner));
    for (let attempt = 0; attempt < 5; attempt++) {
      await ConversationService.purgeExpired(500);
      const [remaining] = await db`SELECT count(*)::int count FROM conversations WHERE tenant_id=${tenant.id} AND id=${conversation.id}`;
      if (Number(remaining.count) === 0) break;
    }
    const [remaining] = await db`SELECT count(*)::int count FROM conversations WHERE tenant_id=${tenant.id} AND id=${conversation.id}`;
    assert.equal(Number(remaining.count), 0);
    const dependentTables = await db`SELECT table_name FROM information_schema.columns
      WHERE table_schema='public' AND column_name='conversation_id' AND table_name<>'conversations' ORDER BY table_name`;
    for (const row of dependentTables) {
      const table = String(row.table_name).replaceAll('"', '""');
      const [count] = await db.unsafe(`SELECT count(*)::int count FROM "${table}" WHERE conversation_id=$1`, [conversation.id]);
      assert.equal(Number(count.count), 0, `${table} retained conversation data after purge`);
    }

    assert.equal(manualQueue.id.length, 36);
    assert.equal(admin.role, 'admin');
    console.log('Module 5.12 deterministic live acceptance passed: two-tenant roles, deterministic knowledge and AI usage, policy handoff, honest queueing, targeted routing, competing takeover, capacity, suppression, encrypted ordered human delivery, transfer, snooze/resume, resolve/reopen, later handback, fresh retrieval, analytics, authorization denial, and retention purge.');
  } finally {
    await ConversationCache.close().catch(() => {});
    await closeDbClient().catch(() => {});
    await cleanup(db, tenantIds);
    await db.end();
  }
}

main().catch(error => {
  console.error('Module 5.12 live acceptance failed:', error.stack || error.message || error.code || error);
  process.exit(1);
});
