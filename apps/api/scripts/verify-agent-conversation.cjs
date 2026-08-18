const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AgentPolicy } = require('../dist/modules/assistant/agent-policy.js');
const { resolveConversationDecision, socialMessage } = require('../dist/modules/assistant/agent-orchestrator.js');
const { IntentRouter } = require('../dist/modules/assistant/intent-router.js');
const { planRetrievalQuery } = require('../dist/modules/assistant/retrieval-query-planner.js');
const { buildOpenRouterRequest } = require('../dist/modules/generation/generation.provider.js');
const { buildGroundedContract } = require('@ai-saas/shared');

const product = {
  knowledge_item_id: '10000000-0000-4000-8000-000000000001',
  name: 'AeroBuds Pro',
  sku: 'NS-AUDIO-100',
};
const context = {
  authority: 'customer_context_only',
  active_product: product,
  request_focus: {
    answer_type: 'product_details',
    scope: 'summary',
    product,
    clarification_count: 0,
    last_clarification: null,
  },
};
const providerDecision = (overrides = {}) => ({
  intent: 'sales_discovery',
  confidence: 0.82,
  route: 'provider',
  reason_code: 'PROVIDER_CLASSIFICATION',
  speech_act: 'question',
  answer_type: 'general',
  scope: 'summary',
  customer_name: null,
  canonical_query: null,
  product_mentions: [],
  requested_locale: null,
  ...overrides,
});

for (const message of [
  'just all',
  'all details',
  'tell me everything',
  'give me the complete information',
  'oya dannawa okkoma kiyanna',
  'full details please',
]) {
  const resolved = resolveConversationDecision(message, providerDecision({ scope: 'all' }), context);
  assert.equal(resolved.intent, 'product_search', `${message} did not resolve to product search`);
  assert.equal(resolved.answer_type, 'product_details', `${message} lost the pending answer type`);
  assert.equal(resolved.scope, 'all', `${message} did not resolve the requested scope`);
  assert.deepEqual(resolved.product_mentions, ['AeroBuds Pro', 'NS-AUDIO-100']);
}

const directDetails = resolveConversationDecision(
  'can you give me product details?',
  providerDecision({ answer_type: 'product_details', scope: 'summary' }),
  { authority: 'customer_context_only', active_product: product },
);
assert.equal(directDetails.intent, 'product_search');
assert.equal(AgentPolicy.decide(directDetails, 'consideration').kind, 'grounded');
assert.equal(AgentPolicy.decide(providerDecision(), 'new').nextAction, 'ask_discovery_question');
const warrantyPrecedence = resolveConversationDecision(
  'does it have a warranty?',
  providerDecision({ answer_type: 'warranty', scope: 'specific' }),
  context,
);
assert.equal(warrantyPrecedence.intent, 'support');
assert.equal(AgentPolicy.decide(warrantyPrecedence, 'consideration').stage, 'support');

const introduction = providerDecision({ intent: 'greeting', speech_act: 'introduction', customer_name: 'Dineth', canonical_query: null });
assert.equal(introduction.speech_act, 'introduction');
assert.equal(introduction.customer_name, 'Dineth');
const profile = { welcome_enabled: true, welcome_message: 'Hello! How can I help today?', goodbye_enabled: true, goodbye_message: 'Goodbye.' };
assert.match(socialMessage('greeting', profile, 'english', 'Dineth', 'introduction'), /Hello Dineth, nice to meet you/);
assert.equal(socialMessage('greeting', profile, 'english', 'dineth', 'greeting'), 'Hello Dineth! How can I help today?');
assert.equal(socialMessage('social', profile, 'english', null, 'help_request'), 'Of course, I can help. What do you need?');

const warranty = resolveConversationDecision(
  'what about the warranty?',
  providerDecision({ intent: 'support', answer_type: 'warranty', scope: 'specific' }),
  context,
);
assert.equal(warranty.intent, 'support');
assert.equal(warranty.answer_type, 'warranty');

const query = planRetrievalQuery('is this prodcut have warrenty?', 'support', context, 'warranty', [], 'specific', 'Does the AeroBuds Pro have a warranty?');
assert.match(query, /^AeroBuds Pro NS-AUDIO-100 warranty guarantee repair returns support policy Does the AeroBuds Pro have a warranty\?$/);
const allQuery = planRetrievalQuery('tell me everything', 'product_search', context, 'product_details', [], 'all');
assert.match(allQuery, /^AeroBuds Pro NS-AUDIO-100 product details specifications features/);
assert.match(allQuery, /warranty materials dimensions compatibility included items full information/);

const prepared = buildGroundedContract({
  query: 'tell me everything',
  answerType: 'product_details',
  requestScope: 'all',
  responseStyle: { tone: 'warm', length: 'detailed', objective: 'assist' },
  locale: 'en',
  channel: 'web',
  evidence: [],
});
assert.equal(prepared.request.request_scope, 'all');
assert.deepEqual(prepared.request.response_style, { tone: 'warm', length: 'detailed', objective: 'assist' });
const generationRequest = buildOpenRouterRequest(prepared.request, 'test/model', 500);
const generationInput = JSON.parse(generationRequest.messages[1].content);
assert.equal(generationInput.request_scope, 'all');
assert.deepEqual(generationInput.response_style, { tone: 'warm', length: 'detailed', objective: 'assist' });
assert.match(generationInput.task, /include every relevant fact supported by the supplied evidence/i);

const routerSource = fs.readFileSync(path.join(__dirname, '../src/modules/assistant/intent-router.ts'), 'utf8');
const orchestratorSource = fs.readFileSync(path.join(__dirname, '../src/modules/assistant/agent-orchestrator.ts'), 'utf8');
assert.match(routerSource, /product_details for specifications\/features\/all details/);
assert.match(orchestratorSource, /verified_active_product:customerContext\.active_product/);
assert.match(orchestratorSource, /previousAssistant===localized\[style\]\.discovery/);
assert.doesNotMatch(orchestratorSource, /just all|all details|tell me everything|full details please/i);
assert.doesNotMatch(routerSource, /genericProductMentionWordPattern|explicitProductMention/);
assert.match(routerSource, /canonical_query/);
assert.match(orchestratorSource, /customer_name:customerContext\.customer_name/);
assert.match(orchestratorSource, /previous_semantic_state:customerContext\.semantic_state/);
assert.match(orchestratorSource, /conversationPlan:\{conversation_goal:routed\.decision\.conversation_goal/);
assert.match(routerSource, /conversation_goal describes the customer outcome/);
assert.match(orchestratorSource, /semantic_state:\{intent:routed\.decision\.intent/);
assert.match(orchestratorSource, /HandoffService\.cancel\(input\.tenantId,input\.conversationId,input\.operationId,null\)/);
assert.ok((orchestratorSource.match(/else if\(grounded\.state==='no_evidence'\)\{kind='clarification';grounded=null;/g) || []).length >= 2, 'all no-evidence orchestration branches must clear grounded data');

async function verifyConversationRouting(){
  const provider={classify:async(message)=>{const lower=message.toLowerCase();if(lower.includes('viewstand'))return{decision:providerDecision({intent:'product_search',answer_type:'price',scope:'specific',speech_act:'question',product_mentions:['viewstand foldable'],canonical_query:'What is the price of ViewStand Foldable?'}),attempts:[]};if(lower.includes('iphone')||lower.includes('i phones'))return{decision:providerDecision({intent:'product_search',answer_type:'price',scope:'specific',speech_act:'question',product_mentions:[lower.includes('12')?'iphone 12':'iphone'],canonical_query:'What is the price of the iPhone?'}),attempts:[]};return{decision:providerDecision({intent:'human_request',answer_type:message.includes('order')?'support':'general',speech_act:'question',casual_reply:message.includes('help me')||message.includes('how are you')?'Of course. What can I help you with?':null}),attempts:[]};}};
  const router=new IntentRouter(provider);
  const help=await router.route('you can help me?','en',{});assert.equal(help.decision.intent,'social');assert.equal(help.decision.casual_reply,'Of course. What can I help you with?');
  const greetingHelp=await router.route('hello can you help me?','en',{});assert.equal(greetingHelp.decision.intent,'social');assert.equal(greetingHelp.decision.speech_act,'help_request');
  const wantedHelp=await router.route('i want help','en',{});assert.equal(wantedHelp.decision.intent,'social');assert.equal(wantedHelp.decision.speech_act,'help_request');
  const wellbeing=await router.route('how are you?','en',{});assert.equal(wellbeing.decision.intent,'social');
  assert.equal(wellbeing.decision.speech_act,'wellbeing');
  const greetingWellbeing=await router.route('hii how are you?','en',{});assert.equal(greetingWellbeing.decision.intent,'social');
  assert.equal(greetingWellbeing.decision.speech_act,'wellbeing');
  const brokenWellbeing=await router.route('hello how r u?','en',{});assert.equal(brokenWellbeing.decision.intent,'social');
  assert.equal(brokenWellbeing.decision.speech_act,'wellbeing');
  const declined=await router.route('no need any','en',{});assert.equal(declined.decision.intent,'goodbye');assert.equal(declined.decision.speech_act,'decline');
  const frustrated=await router.route('fuck this still not working','en',{});assert.equal(frustrated.decision.intent,'complaint');
  const discovery=await router.route('My budget is 1000 and I prefer something lightweight.','en',{});assert.equal(discovery.decision.intent,'sales_discovery');
  const recommendation=await router.route('Recommend a laptop for travel.','en',{});assert.equal(recommendation.decision.intent,'product_search');
  const support=await router.route('How long is standard shipping?','en',{});assert.equal(support.decision.intent,'support');
  const explicit=await router.route('connect me to a human agent','en',{});assert.equal(explicit.decision.intent,'human_request');
  const cancelled=await router.route('i not need human help','en',{});assert.equal(cancelled.decision.intent,'cancel_handoff');assert.equal(AgentPolicy.decide(cancelled.decision,'handoff').kind,'action');
  const rejected=await router.route('please help with my order','en',{});assert.equal(rejected.decision.intent,'support');
  const correction=await router.route('this not iphone 12','en',{});assert.equal(correction.decision.intent,'product_search');
  assert.deepEqual(correction.decision.product_mentions,['iphone 12']);
  assert.ok(['CUSTOMER_PRODUCT_CORRECTION','PROVIDER_CLASSIFICATION','SEMANTIC_PRODUCT_REQUEST'].includes(correction.decision.reason_code));
  const storeProduct=await router.route('there is any i phones your store?','en',{});assert.equal(storeProduct.decision.intent,'product_search');
  assert.deepEqual(storeProduct.decision.product_mentions,['iphone']);
  assert.equal(storeProduct.decision.scope,'specific');
  const viewStandPrice=await router.route('can i know price about ViewStand Foldable','en',{});assert.equal(viewStandPrice.decision.intent,'product_search');
  assert.deepEqual(viewStandPrice.decision.product_mentions,['viewstand foldable']);
  const iphonePrice=await router.route('can i know price details iphone 12?','en',{});assert.deepEqual(iphonePrice.decision.product_mentions,['iphone 12']);
  const closureRouter=new IntentRouter({classify:async(message)=>({decision:providerDecision({intent:'support',confidence:.96,speech_act:message.includes('hari')?'acknowledgement':'decline',answer_type:'support',casual_reply:message.includes('hari')?'Hari hari. Thawa udawwak onam kiyanna.':'Hari, awulak naha.'}),attempts:[]})});
  assert.equal((await closureRouter.route('hari hari ok','si-Latn',{})).decision.intent,'social');
  assert.equal((await closureRouter.route('na danata echcharai','si-Latn',{})).decision.intent,'goodbye');
  assert.equal((await closureRouter.route('mata tawath udaw ona nah','si-Latn',{})).decision.intent,'goodbye');
  const plannedRouter=new IntentRouter({classify:async()=>({decision:providerDecision({intent:'product_search',confidence:.91,speech_act:'question',answer_type:'price',conversation_goal:'get_information',requested_information:['current price'],missing_information:[],recommended_action:'search_knowledge',language_style:'english',product_mentions:['viewstand foldable'],canonical_query:'What is the current price of ViewStand Foldable?'}),attempts:[]})});
  const planned=(await plannedRouter.route('how much is that?','en',{})).decision;
  assert.equal(planned.conversation_goal,'get_information');
  assert.deepEqual(planned.requested_information,['current price']);
  assert.equal(planned.recommended_action,'search_knowledge');
}

verifyConversationRouting().then(()=>console.log('Agent conversation regression passed: natural casual routing, semantic follow-ups, safe handoff decisions, active-product resolution, and repetition protection.')).catch(error=>{console.error(error);process.exit(1);});
