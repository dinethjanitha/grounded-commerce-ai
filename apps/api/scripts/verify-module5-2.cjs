const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'../../..');
function read(file){return fs.readFileSync(path.join(root,file),'utf8');}
const migration=read('packages/shared/src/db/migrations/0029_queue_assignment_persistence.sql');
const hardening=read('packages/shared/src/db/migrations/0030_assignment_operation_idempotency.sql');
for(const table of ['conversation_queues','queue_agent_eligibility','handoff_requests','conversation_assignments','conversation_internal_notes','conversation_tags','conversation_tag_links','conversation_operational_events']){
  if(!migration.includes(`CREATE TABLE ${table}`))throw new Error(`Missing ${table}.`);
  if(!migration.includes(`ALTER TABLE %I FORCE ROW LEVEL SECURITY`))throw new Error('Forced RLS loop is missing.');
}
for(const invariant of ['handoff_one_unresolved','assignment_one_active','assignment_one_accepted','operational_events_append_only','UNIQUE (tenant_id,operation_id)'])if(!migration.includes(invariant))throw new Error(`Missing invariant ${invariant}.`);
const service=read('apps/api/src/modules/operations/operations.service.ts');
const assignments=read('apps/api/src/modules/operations/assignment.service.ts');
if(!service.includes('encryptConversationValue'))throw new Error('Internal notes are not encrypted.');
if(!service.includes('FOR UPDATE'))throw new Error('Queue mutations are not locked.');
for(const boundary of ['assignment_operation_keys','assignment_history_immutable','tenant ownership is immutable'])if(!hardening.includes(boundary))throw new Error(`Missing hardening boundary ${boundary}.`);
for(const behavior of ['requestHandoff','offer(','accept(','release(','FOR UPDATE OF c,a','lease_expires_at<=CURRENT_TIMESTAMP'])if(!assignments.includes(behavior))throw new Error(`Missing assignment behavior ${behavior}.`);
const app=read('apps/api/src/app.ts');if(!app.includes('operationsRouter'))throw new Error('Operations API is not mounted.');
const bff=read('apps/dashboard/src/app/api/bff/tenant/conversation-queues/route.ts');if(!bff.includes('authorizedBackendRequest'))throw new Error('Queue BFF is not protected.');
console.log('Module 5.2 persistence contracts and boundaries verified.');
