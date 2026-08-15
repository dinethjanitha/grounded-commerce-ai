import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { z } from 'zod';
import type { AgentOrchestratorInput, AgentOrchestratorOptions, OrchestratedTurn } from './agent-orchestrator.js';
import { AgentOrchestrator } from './agent-orchestrator.js';
import { IntentRouter, type IntentRoutingResult } from './intent-router.js';
import { SalesStateService } from './sales-state.service.js';

const uuid=z.string().uuid();

type RuntimeState={
  input: AgentOrchestratorInput;
  options: AgentOrchestratorOptions;
  routing: IntentRoutingResult|null;
  result: OrchestratedTurn|null;
};

const RuntimeState=Annotation.Root({
  input: Annotation<AgentOrchestratorInput>(),
  options: Annotation<AgentOrchestratorOptions>(),
  routing: Annotation<IntentRoutingResult|null>(),
  result: Annotation<OrchestratedTurn|null>(),
});

function validateInput(input:AgentOrchestratorInput){
  try{
    uuid.parse(input.tenantId);
    uuid.parse(input.conversationId);
    uuid.parse(input.operationId);
    if(!input.message.trim()||input.message.length>12_000)throw new Error('AGENT_INPUT_INVALID');
    if(!input.requestId.trim()||input.requestId.length>200)throw new Error('AGENT_REQUEST_INVALID');
    if(!(input.retention instanceof Date)||Number.isNaN(input.retention.getTime()))throw new Error('AGENT_RETENTION_INVALID');
  }catch{throw new Error('AGENT_INPUT_INVALID');}
}

const graph=new StateGraph(RuntimeState)
  .addNode('validate_context',async(state:RuntimeState)=>{validateInput(state.input);return {};})
  .addNode('semantic_understanding',async(state:RuntimeState)=>{
    const customerContext=await SalesStateService.getContext(state.input.tenantId,state.input.conversationId);
    const conversationContext=state.input.conversationContext||{};
    const routing=await new IntentRouter(state.options.classifier).route(state.input.message,state.input.locale,{
      summary:typeof conversationContext.summary==='string'?conversationContext.summary:null,
      recent_turns:Array.isArray(conversationContext.recent_turns)?conversationContext.recent_turns.slice(-6):[],
      customer_name:customerContext.customer_name||null,
      verified_active_product:customerContext.active_product||null,
      last_request:customerContext.request_focus||null,
    });
    return {routing};
  })
  .addNode('execute_turn',async(state:RuntimeState)=>({result:await AgentOrchestrator.runLegacy(state.input,{...state.options,routed:state.routing||undefined})}))
  .addNode('complete',async(state:RuntimeState)=>{if(!state.result)throw new Error('AGENT_RESULT_MISSING');return {};})
  .addEdge(START,'validate_context')
  .addEdge('validate_context','semantic_understanding')
  .addEdge('semantic_understanding','execute_turn')
  .addEdge('execute_turn','complete')
  .addEdge('complete',END)
  .compile();

export async function runLangGraphAgent(input:AgentOrchestratorInput,options:AgentOrchestratorOptions={}):Promise<OrchestratedTurn>{
  const state=await graph.invoke({input,options,routing:null,result:null},{recursionLimit:8});
  if(!state.result)throw new Error('AGENT_RESULT_MISSING');
  return state.result;
}
