const assert=require('node:assert/strict');
const {runLangGraphAgent,buildAgentPlan,verifyAgentTurn}=require('../dist/modules/assistant/agent-runtime.js');

async function main(){
  const plan=buildAgentPlan({
    decision:{
      intent:'product_search',confidence:0.92,route:'deterministic',reason_code:'TEST_PRODUCT_REQUEST',
      speech_act:'question',answer_type:'product_details',scope:'summary',customer_name:null,
      casual_reply:null,canonical_query:'product details',product_mentions:[],requested_locale:null,
    },
    attempts:[],
  },'new');
  assert.equal(plan.action,'retrieve_knowledge');
  assert.equal(plan.tool_name,'knowledge.search');
  assert.equal(plan.intent,'product_search');

  assert.throws(
    ()=>verifyAgentTurn({turn:{kind:'grounded',grounded:{citations:[]}},references:[],generation:{},attempts:[]}),
    /AGENT_GROUNDED_VERIFICATION_FAILED/,
  );

  await assert.rejects(
    runLangGraphAgent({tenantId:'not-a-uuid',conversationId:'not-a-uuid',operationId:'not-a-uuid',message:'hello',locale:'en',channel:'web',role:'customer',requestId:'runtime-test',brandName:'Test',conversationContext:{},retention:new Date(Date.now()+60_000)},{}),
    /AGENT_INPUT_INVALID/,
  );
  console.log('LangGraph runtime verified: typed planning, grounded citation rejection, and invalid context rejection.');
}

main().catch((error)=>{console.error(error);process.exitCode=1;});
