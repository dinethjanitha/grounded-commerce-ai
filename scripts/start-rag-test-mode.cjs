const { spawnSync } = require('node:child_process');
const path = require('node:path');
const dotenv = require('dotenv');

const root=path.resolve(__dirname,'..');
dotenv.config({path:path.join(root,'.env')});
const environment={...process.env,CATALOG_WORKER_ENABLED:'false',FAQ_WORKER_ENABLED:'false',DOCUMENT_WORKER_ENABLED:'false',INDEX_WORKER_ENABLED:'false'};
const result=spawnSync('docker',['compose','up','-d','--force-recreate','rag-service'],{cwd:root,env:environment,stdio:'inherit',shell:false});
if(result.error)throw result.error;
if(result.status!==0)process.exit(result.status||1);
