const crypto=require('node:crypto');const path=require('node:path');const dotenv=require('dotenv');const postgres=require('postgres');
dotenv.config({path:path.resolve(__dirname,'../../../.env')});
const {WidgetService}=require('../dist/modules/widget/widget.service.js');const {closeDbClient}=require('@ai-saas/shared');
const must=(condition,message)=>{if(!condition)throw new Error(message)};
(async()=>{const admin=postgres(process.env.MIGRATION_DATABASE_URL,{max:1});const suffix=Date.now().toString(36);let tenant;
try{
 [tenant]=await admin`INSERT INTO tenants(name,domain,status) VALUES (${`Widget ${suffix}`},${`widget-${suffix}.test`},'active') RETURNING id`;
 const[user]=await admin`INSERT INTO users(tenant_id,email,password_hash,full_name,role,email_verified_at) VALUES (${tenant.id},${`owner-${suffix}@test.invalid`},'hash','Widget Owner','owner',CURRENT_TIMESTAMP) RETURNING id`;
 const context={actorId:user.id,actorRole:'owner',requestId:crypto.randomUUID()};
 const created=await WidgetService.create(tenant.id,{label:'Storefront',allowed_origins:['https://shop.example.com:443'],public_config:{assistant_name:'Support'}},context);
 must(/^wpk_/.test(created.publishable_key),'Full key was not returned at creation.');must(!JSON.stringify(created.installation).includes(created.publishable_key),'List representation exposed full key.');
 const[stored]=await admin`SELECT key_lookup_hash,allowed_origins FROM widget_installations WHERE id=${created.installation.id}`;must(stored.key_lookup_hash===crypto.createHash('sha256').update(created.publishable_key).digest('hex'),'Key is not hashed at rest.');must(stored.allowed_origins[0]==='https://shop.example.com','Default HTTPS port was not normalized.');
 const config=await WidgetService.publicConfig(created.publishable_key,'https://shop.example.com');must(config.company_name===`Widget ${suffix}`&&!('tenant_id'in config),'Public config leaked tenant identity.');
 for(const bad of ['https://evil.shop.example.com','https://shop.example.com.evil.test','https://shop.example.com/path','null']){let denied=false;try{await WidgetService.publicConfig(created.publishable_key,bad)}catch{denied=true}must(denied,`Origin was accepted: ${bad}`)}
 const bootstrap=crypto.randomUUID();const first=await WidgetService.bootstrap(created.publishable_key,'https://shop.example.com',bootstrap);const second=await WidgetService.bootstrap(created.publishable_key,'https://shop.example.com',bootstrap,first.session_token);
 const sessions=await admin`SELECT credential_hash,customer_id,identity_id FROM widget_anonymous_sessions WHERE installation_id=${created.installation.id}`;must(sessions.length===1,'Bootstrap was not idempotent.');must(!JSON.stringify(sessions).includes(first.session_token)&&!JSON.stringify(sessions).includes(second.session_token),'Raw session token stored.');
 const resolved=await WidgetService.resolveSession(first.session_token,'https://shop.example.com');must(resolved.customer_id===sessions[0].customer_id,'Grace credential did not resolve same customer.');
 let crossOrigin=false;try{await WidgetService.resolveSession(second.session_token,'https://other.example.com')}catch{crossOrigin=true}must(crossOrigin,'Session was not origin-bound.');
 const rotated=await WidgetService.rotate(tenant.id,created.installation.id,context);let oldDenied=false;try{await WidgetService.publicConfig(created.publishable_key,'https://shop.example.com')}catch{oldDenied=true}must(oldDenied,'Old publishable key survived rotation.');
 await WidgetService.update(tenant.id,created.installation.id,{enabled:false},context);let disabled=false;try{await WidgetService.publicConfig(rotated.publishable_key,'https://shop.example.com')}catch{disabled=true}must(disabled,'Disabled installation resolved.');
 await WidgetService.update(tenant.id,created.installation.id,{enabled:true},context);await admin`UPDATE tenants SET status='suspended' WHERE id=${tenant.id}`;let suspended=false;try{await WidgetService.publicConfig(rotated.publishable_key,'https://shop.example.com')}catch{suspended=true}must(suspended,'Suspended tenant resolved.');
 console.log('Module 6.1 live database acceptance passed.');
}finally{if(tenant)await admin.begin(async sql=>{await sql`SELECT set_config('app.security_record_maintenance','on',true)`;await sql`DELETE FROM tenants WHERE id=${tenant.id}`});await Promise.all([admin.end(),closeDbClient()]);}})().catch(e=>{console.error(e.message);process.exit(1)});
