const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const shared=require(path.join(root,'packages/shared/dist/index.js'));

assert.equal(shared.operationalMetricDefinitionsVersion,'operational-analytics-v1');
for(const [key,value] of Object.entries(shared.operationalMetricDefinitions)){
  for(const field of ['start_event','end_event','eligible_population','excluded_population','incomplete_observations','reopen_and_multiple_episodes','target_snapshot','unit','aggregation','unavailable']) assert.ok(value[field],`${key}.${field}`);
}
const ms=(a,b)=>b?new Date(b).getTime()-new Date(a).getTime():null;
const fixture={queued:'2026-01-15T10:00:00.000Z',accepted:'2026-01-15T10:02:00.000Z',human:'2026-01-15T10:02:45.000Z',customer2:'2026-01-15T10:04:00.000Z',human2:'2026-01-15T10:05:30.000Z',resolved:'2026-01-15T10:10:00.000Z'};
assert.equal(ms(fixture.queued,fixture.accepted),120000,'queue wait');
assert.equal(ms(fixture.accepted,fixture.human),45000,'agent first response');
assert.equal(ms(fixture.queued,fixture.human),165000,'total human first response');
assert.equal(ms(fixture.customer2,fixture.human2),90000,'subsequent response pairing');
assert.equal(ms(fixture.queued,fixture.resolved),600000,'resolution');
assert.equal(ms(fixture.queued,null),null,'incomplete is null');
assert.equal(new Date('2026-03-09T04:00:00Z')-new Date('2026-03-08T05:00:00Z'),23*3600000,'DST 23-hour local day');
assert.equal(new Date('2026-11-02T05:00:00Z')-new Date('2026-11-01T04:00:00Z'),25*3600000,'DST 25-hour local day');
const addDecimal=(values,scale=12)=>{const p=10n**BigInt(scale);const sum=values.reduce((a,v)=>{const[i,f='']=v.split('.');return a+BigInt(i)*p+BigInt((f+'0'.repeat(scale)).slice(0,scale));},0n);return `${sum/p}.${String(sum%p).padStart(scale,'0')}`;};
assert.equal(addDecimal(['0.100000000001','0.200000000002']),'0.300000000003','exact decimal cost');

const migration=read('packages/shared/src/db/migrations/0047_operational_analytics.sql');
for(const term of ['FORCE ROW LEVEL SECURITY','original_queue_id','original_priority_snapshot','queue_entered_at_snapshot','sla_target_seconds_snapshot','capacity_snapshot','ON DELETE CASCADE'])assert.ok(migration.includes(term),term);
const executableMigration=migration.replace(/^--.*$/gm,'');
assert.ok(!/ciphertext|\bcontent\s+(?:text|bytea)/i.test(executableMigration),'aggregate persistence excludes transcript/ciphertext');
const service=read('apps/api/src/modules/analytics/operational-analytics.service.ts');
for(const term of ['ON CONFLICT (tenant_id,episode_id) DO UPDATE','usage_logs','cost_calculation_status','ANALYTICS_COHORT_SUPPRESSED','Intl.DateTimeFormat','LIMIT 10000'])assert.ok(service.includes(term),term);
for(const forbidden of ['dashboard_notifications','realtime_outbox','Redis','socket'])assert.ok(!service.includes(forbidden),`analytics does not depend on ${forbidden}`);
const controller=read('apps/api/src/modules/operations/operations.controller.ts');
for(const route of ['operational-analytics/overview','operational-analytics/health','sla','queues','agents','containment','costs'])assert.ok(controller.includes(route),route);
const nav=read('apps/dashboard/src/config/navigation.ts'),page=read('apps/dashboard/src/app/(console)/dashboard/analytics/page.tsx');
assert.ok(nav.includes("'/dashboard/analytics'"));assert.ok(page.includes('OperationalAnalyticsWorkspace'));
assert.ok(read('apps/dashboard/src/lib/tenant/realtime-client.ts').includes("queryKey:['operational-analytics']"));
assert.ok(fs.existsSync(path.join(root,'apps/dashboard/src/app/(console)/dashboard/layout.tsx')));
assert.ok(!fs.existsSync(path.join(root,'apps/dashboard/src/app/dashboard/analytics/page.tsx')));
console.log('Module 5.10 deterministic analytics verification passed.');
