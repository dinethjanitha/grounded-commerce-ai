import type { AssistantIntentDecision, AssistantNextAction, SalesStage } from '@ai-saas/shared';

export type AgentPolicyDecision={kind:'social'|'grounded'|'clarification'|'action'|'handoff'|'boundary';nextAction:AssistantNextAction;stage:SalesStage;freshEvidence:boolean;sensitiveAllowed:boolean;reasonCode:string};
export class AgentPolicy {
  static decide(intent:AssistantIntentDecision,current:SalesStage):AgentPolicyDecision{
    if(intent.confidence<0.65)return{kind:'clarification',nextAction:'clarify_intent',stage:current,freshEvidence:false,sensitiveAllowed:false,reasonCode:'LOW_CONFIDENCE_CLARIFY'};
    if(['greeting','thanks','goodbye','social'].includes(intent.intent))return{kind:'social',nextAction:intent.intent==='goodbye'?'close_conversation':'respond_socially',stage:intent.intent==='goodbye'?'closed':current,freshEvidence:false,sensitiveAllowed:false,reasonCode:'SOCIAL_FAST_PATH'};
    if(intent.intent==='language_change')return{kind:'social',nextAction:'change_language',stage:current,freshEvidence:false,sensitiveAllowed:false,reasonCode:'LANGUAGE_CHANGE_REQUEST'};
    if(intent.intent==='human_request')return{kind:'handoff',nextAction:'request_handoff',stage:'handoff',freshEvidence:false,sensitiveAllowed:true,reasonCode:'CUSTOMER_REQUESTED_HANDOFF'};
    if(intent.intent==='cancel_handoff')return{kind:'action',nextAction:'cancel_handoff',stage:current==='handoff'?'discovery':current,freshEvidence:false,sensitiveAllowed:true,reasonCode:'CUSTOMER_CANCELLED_HANDOFF'};
    if(intent.intent==='out_of_scope')return{kind:'boundary',nextAction:'set_boundary',stage:current,freshEvidence:false,sensitiveAllowed:false,reasonCode:'OUT_OF_SCOPE_BOUNDARY'};
    if(intent.intent==='complaint')return{kind:'clarification',nextAction:'clarify_intent',stage:'support',freshEvidence:false,sensitiveAllowed:false,reasonCode:'COMPLAINT_EMPATHY'};
    if(intent.intent==='sales_discovery'&&intent.answer_type==='general')return{kind:'clarification',nextAction:'ask_discovery_question',stage:'discovery',freshEvidence:false,sensitiveAllowed:false,reasonCode:'DISCOVERY_QUESTION'};
    if(intent.intent==='product_comparison')return{kind:'grounded',nextAction:'compare_products',stage:'consideration',freshEvidence:true,sensitiveAllowed:false,reasonCode:'FRESH_COMPARISON'};
    if(intent.intent==='support')return{kind:'grounded',nextAction:'search_knowledge',stage:'support',freshEvidence:true,sensitiveAllowed:false,reasonCode:'FRESH_SUPPORT_EVIDENCE'};
    return{kind:'grounded',nextAction:'search_knowledge',stage:current==='new'?'recommendation':current,freshEvidence:true,sensitiveAllowed:false,reasonCode:'FRESH_PRODUCT_EVIDENCE'};
  }
}
