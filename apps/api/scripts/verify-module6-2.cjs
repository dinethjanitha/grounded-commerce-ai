const fs=require('node:fs');const path=require('node:path');const root=path.resolve(__dirname,'../../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');const must=(v,m)=>{if(!v)throw new Error(m)};
const migration=read('packages/shared/src/db/migrations/0052_widget_conversation_realtime.sql');
for(const token of ['widget_realtime_tickets','FORCE ROW LEVEL SECURITY','widget_rt_conversation_fk','expires_at'])must(migration.includes(token),`Missing ${token}`);
const controller=read('apps/api/src/modules/widget/widget.controller.ts');
for(const token of ['/start','/messages','realtime-ticket','authenticateWidgetSession',"req.method === 'OPTIONS'",'Access-Control-Allow-Methods',"'Content-Type, Authorization, X-Request-ID'"])must(controller.includes(token),`Missing widget route or preflight boundary ${token}`);
const service=read('apps/api/src/modules/conversations/conversation.service.ts');must(service.includes("channel !== 'playground'")===false,'Web channel is not accepted by conversation boundary.');must(service.includes('customerMessages'),'Customer-safe history contract missing.');
console.log('Module 6.2 focused static acceptance passed.');
