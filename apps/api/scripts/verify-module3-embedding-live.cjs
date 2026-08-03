const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');
const Redis = require('ioredis');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
const { app } = require('../dist/app.js');
const { closeDbClient, createQdrantClient } = require('@ai-saas/shared');
const { closeRateLimiterRedis } = require('../dist/middleware/rate-limiter.middleware.js');
for (const name of ['MIGRATION_DATABASE_URL','DATABASE_URL','QDRANT_URL','QDRANT_API_KEY','REDIS_URL','RAG_INTERNAL_API_KEY']) {
  if (!process.env[name]) throw new Error(`${name} is required.`);
}

const adminSql = postgres(process.env.MIGRATION_DATABASE_URL,{max:1});
const qdrant = createQdrantClient(process.env.QDRANT_URL,process.env.QDRANT_API_KEY);
const redis = new Redis(process.env.REDIS_URL,{lazyConnect:true,maxRetriesPerRequest:1});
const suffix=crypto.randomBytes(6).toString('hex');
const password='Embedding-live-password-123';
const tenantIds=[];
let server; let baseUrl; let collection;

async function body(response){ const value=await response.text(); if(!value)return null; try{return JSON.parse(value);}catch{return {error:value.slice(0,200)};} }
async function request(method,route,token,value){ const headers={}; if(token)headers.Authorization=`Bearer ${token}`; if(value!==undefined)headers['Content-Type']='application/json';
  const response=await fetch(`${baseUrl}${route}`,{method,headers,body:value===undefined?undefined:JSON.stringify(value)}); return {response,body:await body(response)}; }
async function register(label){ const result=await request('POST','/api/v1/auth/register',null,{company_name:`Embedding ${label}`,domain:`embedding-${label}-${suffix}.test`,vertical:'services',full_name:`${label} Owner`,email:`${label}-${suffix}@example.test`,password});
  assert.equal(result.response.status,201,JSON.stringify(result.body)); tenantIds.push(result.body.tenant.id); return result.body; }
async function create(token,kind,title,content,structured_data){ const result=await request('POST','/api/v1/tenant/knowledge',token,{kind,title,content,language:'en',tags:[kind],structured_data}); assert.equal(result.response.status,201,JSON.stringify(result.body)); return result.body.item; }
async function publish(token,id){ const result=await request('POST',`/api/v1/tenant/knowledge/${id}/publish`,token); assert.equal(result.response.status,200,JSON.stringify(result.body)); }
async function runIndex(){ const response=await fetch('http://127.0.0.1:8000/v1/index-jobs/run-once',{method:'POST',headers:{'X-Internal-API-Key':process.env.RAG_INTERNAL_API_KEY}}); const result=await body(response); assert.equal(response.status,200,JSON.stringify(result)); return result; }
async function drain(){ for(let attempt=0;attempt<30;attempt+=1){ const result=await runIndex(); if(result.status==='idle')return; } throw new Error('Index worker did not become idle.'); }
function filter(tenantId,...conditions){ return {must:[{key:'tenant_id',match:{value:tenantId}},...conditions]}; }
async function count(tenantId,...conditions){ return (await qdrant.count(collection,{filter:filter(tenantId,...conditions),exact:true})).count; }

async function main(){
  await new Promise((resolve)=>{server=app.listen(0,'127.0.0.1',()=>{baseUrl=`http://127.0.0.1:${server.address().port}`;resolve();});});
  assert.equal((await request('GET','/health')).response.status,200);
  const ragHealth=await fetch('http://127.0.0.1:8000/health'); assert.equal(ragHealth.status,200);
  await redis.connect(); assert.equal(await redis.ping(),'PONG');
  if(process.env.S3_ENDPOINT){ const minio=await fetch(new URL('/minio/health/live',process.env.S3_ENDPOINT)); assert.ok(minio.ok); }

  const ownerA=await register('A'); const ownerB=await register('B');
  const product=await create(ownerA.access_token,'product','Travel keyboard','Name: Travel keyboard\nSKU: SHARED-SKU\nAvailability: in stock',{name:'Travel keyboard',sku:'SHARED-SKU',category:'Accessories',availability:'in_stock',price:'79.00',currency:'USD'});
  const faq=await create(ownerA.access_token,'faq','Do you deliver?','Question: Do you deliver?\nAnswer: Yes, within three business days.',{question:'Do you deliver?',answer:'Yes, within three business days.',category:'Shipping'});
  const policy=await create(ownerA.access_token,'policy','Returns policy','Returns are accepted within 14 days.',{source:{parser_version:'live-contract-v1'}});
  const otherProduct=await create(ownerB.access_token,'product','Other tenant keyboard','Name: Other tenant keyboard\nSKU: SHARED-SKU',{name:'Other tenant keyboard',sku:'SHARED-SKU',category:'Private'});
  for(const item of [product,faq,policy])await publish(ownerA.access_token,item.id); await publish(ownerB.access_token,otherProduct.id);
  await drain();
  const [generation]=await adminSql`SELECT * FROM embedding_index_generations WHERE status='active' ORDER BY generation DESC LIMIT 1`;
  assert.ok(generation); collection=generation.physical_collection_name; assert.equal(Number(generation.dimension),Number(process.env.EMBEDDING_DIMENSION||1024));
  assert.equal(await count(ownerA.tenant.id),3); assert.equal(await count(ownerB.tenant.id),1);
  const search=await qdrant.search(collection,{vector:Array(Number(generation.dimension)).fill(0.01),limit:10,with_payload:true,filter:filter(ownerA.tenant.id)});
  assert.ok(search.length>=1); assert.ok(search.every(point=>point.payload.tenant_id===ownerA.tenant.id));

  const oldDetail=await request('GET',`/api/v1/tenant/knowledge/${product.id}`,ownerA.access_token); const oldRevision=oldDetail.body.versions[0].id;
  const update=await request('PATCH',`/api/v1/tenant/knowledge/${product.id}`,ownerA.access_token,{content:'Name: Travel keyboard\nSKU: SHARED-SKU\nAvailability: sold out',structured_data:{name:'Travel keyboard',sku:'SHARED-SKU',category:'Accessories',availability:'out_of_stock',price:'79.00',currency:'USD'}});
  assert.equal(update.response.status,200,JSON.stringify(update.body)); await publish(ownerA.access_token,product.id); await drain();
  const newDetail=await request('GET',`/api/v1/tenant/knowledge/${product.id}`,ownerA.access_token); const newRevision=newDetail.body.versions[0].id;
  assert.notEqual(newRevision,oldRevision); assert.equal(await count(ownerA.tenant.id,{key:'revision_id',match:{value:oldRevision}}),0); assert.equal(await count(ownerA.tenant.id,{key:'revision_id',match:{value:newRevision}}),1);
  assert.equal(await count(ownerB.tenant.id,{key:'chunk_id',match:{value:'SHARED-SKU'}}),1);

  const archive=await request('POST',`/api/v1/tenant/knowledge/${product.id}/archive`,ownerA.access_token); assert.equal(archive.response.status,200); await drain();
  assert.equal(await count(ownerA.tenant.id,{key:'knowledge_item_id',match:{value:product.id}}),0); assert.equal(await count(ownerB.tenant.id),1);
  const status=await request('GET','/api/v1/tenant/knowledge-index/status',ownerA.access_token); assert.equal(status.response.status,200); assert.equal(status.body.configuration.provider,process.env.EMBEDDING_PROVIDER||'deterministic');
  console.log(`Module 3.6 live acceptance passed with ${generation.provider} embeddings; tenant isolation, replacement, archive deletion, counts, and idempotent worker draining verified.`);
}

main().finally(async()=>{
  if(collection){ for(const tenantId of tenantIds){ try{await qdrant.delete(collection,{wait:true,filter:filter(tenantId)});}catch{} } }
  if(tenantIds.length){try{await adminSql.begin(async sql=>{await sql`SELECT set_config('app.security_record_maintenance','on',true)`;await sql`DELETE FROM tenants WHERE id=ANY(${tenantIds}::uuid[])`;});}catch{}}
  await adminSql.end(); await redis.quit().catch(()=>{}); await closeDbClient(); await closeRateLimiterRedis();
  if(server)await new Promise((resolve)=>server.close(resolve));
}).catch((error)=>{console.error('Module 3.6 live acceptance failed:',error.message||'Unknown error.');process.exitCode=1;});
