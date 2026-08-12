const fs=require('node:fs');const path=require('node:path');const root=path.resolve(__dirname,'../../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');const must=(v,m)=>{if(!v)throw new Error(m)};
const widget=read('apps/widget/src/widget.ts');
must(/attachShadow\(\{\s*mode:\s*['"]closed['"]\s*\}\)/.test(widget),'Widget presentation contract missing closed Shadow DOM');for(const token of ['product_cards','citations','fallback','waiting_for_team','human_active','resolved','Retry is safe','after_cursor','sessionStorage','referrerPolicy','prefers-reduced-motion','forced-colors'])must(widget.includes(token),`Widget presentation contract missing ${token}`);
for(const forbidden of ['localStorage','innerHTML','eval(','tenant_id','provider','ciphertext','safe_diagnostics'])must(!widget.includes(forbidden),`Customer bundle exposes ${forbidden}`);
const service=read('apps/api/src/modules/widget/widget.service.ts');must(service.includes('customerStatus'),'Customer-safe lifecycle projection missing');must(service.includes('conversation_assignments'),'Assignment state is not derived from PostgreSQL');
const controller=read('apps/api/src/modules/widget/widget.controller.ts');for(const route of ['/status','customer_status','realtime-ticket','/events'])must(controller.includes(route),`Missing public recovery/status route ${route}`);
const shared=read('packages/shared/src/types/conversation.ts');for(const contract of ['widgetCustomerStatusSchema','citations:z.array(citationSchema)','productCardSchema'])must(shared.includes(contract),`Shared widget contract missing ${contract}`);
console.log('Module 6.3 focused static acceptance passed.');
