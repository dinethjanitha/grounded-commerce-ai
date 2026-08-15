const assert=require('node:assert/strict');
const {runLangGraphAgent}=require('../dist/modules/assistant/agent-runtime.js');

async function main(){
  await assert.rejects(
    runLangGraphAgent({tenantId:'not-a-uuid',conversationId:'not-a-uuid',operationId:'not-a-uuid',message:'hello',locale:'en',channel:'web',role:'customer',requestId:'runtime-test',brandName:'Test',conversationContext:{},retention:new Date(Date.now()+60_000)},{}),
    /AGENT_INPUT_INVALID/,
  );
  console.log('LangGraph runtime boundary verified: invalid context is rejected before legacy execution.');
}

main().catch((error)=>{console.error(error);process.exitCode=1;});
