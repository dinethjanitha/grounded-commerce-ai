const { spawnSync } = require('node:child_process');
const path = require('node:path');
const dotenv = require('dotenv');

const root=path.resolve(__dirname,'..');
dotenv.config({path:path.join(root,'.env')});
const environment={...process.env,CATALOG_WORKER_ENABLED:'false',FAQ_WORKER_ENABLED:'false',DOCUMENT_WORKER_ENABLED:'false',INDEX_WORKER_ENABLED:'false'};
const result=spawnSync('docker',['compose','up','-d','--force-recreate','rag-service'],{cwd:root,env:environment,stdio:'inherit',shell:false});
if(result.error)throw result.error;
if(result.status!==0)process.exit(result.status||1);
let ready=false;
for(let attempt=0;attempt<30;attempt+=1){
  const health=spawnSync('docker',['compose','exec','-T','rag-service','python','-c',"import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2).read()"],{cwd:root,env:environment,stdio:'ignore',shell:false});
  if(health.status===0){ready=true;break;}
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1000);
}
if(!ready)throw new Error('RAG service did not become healthy in test mode.');
