const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AgentPolicy } = require('../dist/modules/assistant/agent-policy.js');
const { resolveConversationDecision, socialMessage } = require('../dist/modules/assistant/agent-orchestrator.js');
const { IntentRouter } = require('../dist/modules/assistant/intent-router.js');
const { planRetrievalQuery } = require('../dist/modules/assistant/retrieval-query-planner.js');
const { buildOpenRouterRequest } = require('../dist/modules/generation/generation.provider.js');
const { executePreparedResponse } = require('../dist/modules/generation/generation.service.js');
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
const acceptedAlternativeContext = {
  authority: 'customer_context_only',
  active_product: { knowledge_item_id: '10000000-0000-4000-8000-000000000009', name: 'iPhone 15', sku: 'IPH-15' },
};
const returnQuery = planRetrievalQuery(
  'Can I return this product?',
  'support',
  acceptedAlternativeContext,
  'support',
  [],
  'specific',
  'What is the return policy for the selected product?',
);
assert.match(returnQuery, /^iPhone 15 IPH-15 warranty guarantee repair returns support policy /);
assert.match(returnQuery, /return policy for the selected product\?$/);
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
assert.deepEqual(prepared.request.response_style, { tone: 'warm', length: 'detailed', objective: 'assist', language_mode: 'follow_customer', secondary_locale: null, mix_intensity: 'light' });
const generationRequest = buildOpenRouterRequest(prepared.request, 'test/model', 500);
const generationInput = JSON.parse(generationRequest.messages[1].content);
assert.equal(generationInput.request_scope, 'all');
assert.deepEqual(generationInput.response_style, { tone: 'warm', length: 'detailed', objective: 'assist', language_mode: 'follow_customer', secondary_locale: null, mix_intensity: 'light' });
assert.match(generationInput.task, /include every relevant fact supported by the supplied evidence/i);

const appleCollection = buildGroundedContract({
  query: 'there is any apple products?',
  answerType: 'product_details',
  requestScope: 'summary',
  productMentions: ['apple'],
  lookupMode: 'collection',
  entityType: 'brand',
  locale: 'en',
  channel: 'web',
  evidence: [
    { knowledge_item_id: '10000000-0000-4000-8000-000000000003', revision_id: '20000000-0000-4000-8000-000000000003', chunk_id: 'apple-airpods', chunk_type: 'product', title: 'AirPods Pro', content: 'Apple AirPods Pro', product: { name: 'AirPods Pro', brand: 'Apple', sku: 'APPLE-AIRPODS', price: '249.00', currency: 'USD', availability: 'in_stock', product_url: 'https://example.com/airpods' } },
    { knowledge_item_id: '10000000-0000-4000-8000-000000000004', revision_id: '20000000-0000-4000-8000-000000000004', chunk_id: 'apple-watch', chunk_type: 'product', title: 'Apple Watch', content: 'Apple Watch Series 9', product: { name: 'Apple Watch Series 9', brand: 'Apple', sku: 'APPLE-WATCH-9', price: '399.00', currency: 'USD', availability: 'in_stock', product_url: 'https://example.com/watch' } },
  ],
});
assert.equal(appleCollection.preview.state, 'supported');
assert.equal(appleCollection.preview.product_cards.length, 2);
assert.equal(appleCollection.preview.product_cards[0].brand, 'Apple');
const iphoneCollection = buildGroundedContract({
  query: 'there is any i phones your store?',
  answerType: 'availability',
  requestScope: 'summary',
  productMentions: ['i phones'],
  lookupMode: 'collection',
  entityType: 'brand',
  locale: 'en',
  channel: 'web',
  evidence: [{
    knowledge_item_id: '10000000-0000-4000-8000-000000000006', revision_id: '20000000-0000-4000-8000-000000000006',
    chunk_id: 'iphone-15', chunk_type: 'product', title: 'iPhone 15', content: 'iPhone 15 mobile phone',
    product: { name: 'iPhone 15', sku: 'IPH-15', price: '799.00', currency: 'USD', availability: 'in_stock' },
  }],
});
assert.equal(iphoneCollection.preview.state, 'supported', 'A product family stored only in the product name must remain usable evidence.');
assert.equal(iphoneCollection.preview.product_cards[0].name, 'iPhone 15');
const noApple = buildGroundedContract({ query: 'there is any apple products?', answerType: 'product_details', productMentions: ['apple'], lookupMode: 'collection', entityType: 'brand', locale: 'en', channel: 'web', evidence: [{ knowledge_item_id: '10000000-0000-4000-8000-000000000005', revision_id: '20000000-0000-4000-8000-000000000005', chunk_id: 'trailcharge', chunk_type: 'product', title: 'TrailCharge 20000', content: 'Northstar power bank', product: { name: 'TrailCharge 20000', brand: 'Northstar', sku: 'NS-PWR-200' } }] });
assert.equal(noApple.preview.state, 'no_evidence');
assert.match(noApple.preview.fallback.message, /published products matching "apple"/i);

async function verifyNullPreviewSafety() {
  const noEvidencePrepared = { ...prepared, preview: null };
  const execution = await executePreparedResponse(noEvidencePrepared, { generate: async () => { throw new Error('provider must not be called for no evidence'); } });
  assert.equal(execution.result.generation.status, 'skipped');
  assert.equal(execution.result.response.state, 'no_evidence');
  assert.match(execution.result.response.answer, /verified information/i);
}
const unrelatedProduct = buildGroundedContract({
  query: 'can i know details about i phone 14?',
  answerType: 'product_details',
  requestScope: 'specific',
  productMentions: ['iphone 14'],
  locale: 'en',
  channel: 'web',
  evidence: [{
    knowledge_item_id: '10000000-0000-4000-8000-000000000002',
    revision_id: '20000000-0000-4000-8000-000000000002',
    chunk_id: '30000000-0000-4000-8000-000000000002',
    chunk_type: 'product',
    title: 'AeroBuds Pro',
    content: 'AeroBuds Pro wireless headphones.',
    product: { name: 'AeroBuds Pro', sku: 'NS-AUDIO-100', price: '49.99', currency: 'USD', availability: 'in_stock' },
  }],
});
assert.equal(unrelatedProduct.preview.state, 'no_evidence', 'Unrelated product evidence was accepted for a specific product request.');

const routerSource = fs.readFileSync(path.join(__dirname, '../src/modules/assistant/intent-router.ts'), 'utf8');
const orchestratorSource = fs.readFileSync(path.join(__dirname, '../src/modules/assistant/agent-orchestrator.ts'), 'utf8');
const retrievalSource = fs.readFileSync(path.join(__dirname, '../src/modules/retrieval/retrieval.service.ts'), 'utf8');
assert.match(routerSource, /product_details for specifications\/features\/all details/);
assert.match(orchestratorSource, /verified_active_product:customerContext\.active_product/);
assert.match(orchestratorSource, /previousAssistant===localized\[style\]\.discovery/);
assert.doesNotMatch(orchestratorSource, /just all|all details|tell me everything|full details please/i);
assert.doesNotMatch(routerSource, /genericProductMentionWordPattern|explicitProductMention/);
assert.match(routerSource, /canonical_query/);
assert.match(orchestratorSource, /customer_name:customerContext\.customer_name/);
assert.match(orchestratorSource, /previous_semantic_state:customerContext\.semantic_state/);
assert.match(orchestratorSource, /const conversationPlan=\{conversation_goal:routed\.decision\.conversation_goal/);
assert.match(orchestratorSource, /options\.prepare\([^\n]*conversationPlan/);
assert.match(orchestratorSource, /buildGroundedContract\([^\n]*conversationPlan/);
assert.match(orchestratorSource, /lookupMode:routed\.decision\.lookup_mode,entityType:routed\.decision\.entity_type/);
assert.match(orchestratorSource, /routed\.decision\.lookup_mode==='collection'\?'catalog\.search'/);
assert.match(routerSource, /conversation_goal describes the customer outcome/);
assert.match(routerSource, /FACTUAL_REQUEST_OVERRIDES_SOCIAL/);
assert.match(routerSource, /inferModelMention/);
assert.match(retrievalSource, /const maxAttempts = 2/);
assert.match(retrievalSource, /exact_match: false/);
assert.match(retrievalSource, /RAG_MALFORMED_RESPONSE/);
assert.match(retrievalSource, /retrieval_language_filter_fallback/);
assert.match(orchestratorSource, /repairMojibake/);
assert.match(orchestratorSource, /const safeResponse=executed\.result\.response\|\|prepared\.preview/);
assert.match(orchestratorSource, /message=grounded\.answer\|\|grounded\.fallback\?\.message/);
assert.match(orchestratorSource, /semantic_state:\{intent:routed\.decision\.intent/);
assert.match(orchestratorSource, /HandoffService\.cancel\(input\.tenantId,input\.conversationId,input\.operationId,null\)/);
assert.ok((orchestratorSource.match(/grounded=null;references=\[\];/g) || []).length >= 2, 'all no-evidence orchestration branches must clear grounded data');

async function verifyConversationRouting(){
  const pendingAlternative={authority:'customer_context_only',pending_alternative:{requested_entity:'iPhone 15',alternatives:[{knowledge_item_id:'10000000-0000-4000-8000-000000000003',name:'iPhone 12',sku:'IPH-12'}]}};
  const acceptedAlternative=resolveConversationDecision('yes, show me that',providerDecision({intent:'social',speech_act:'acknowledgement',answer_type:'general',casual_reply:'Sure.'}),pendingAlternative);
  assert.equal(acceptedAlternative.intent,'product_search');
  assert.deepEqual(acceptedAlternative.product_mentions,['iPhone 12','IPH-12']);
  assert.equal(acceptedAlternative.reason_code,'ALTERNATIVE_OFFER_ACCEPTED');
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
  const teamRequest=await router.route('yes i want connect with team','en',{});assert.equal(teamRequest.decision.intent,'human_request');
  const acceptedOffer=await router.route('sure','en',{recent_turns:[{role:'assistant',content:'Would you like me to connect you with the team?'},{role:'customer',content:'sure'}]});assert.equal(acceptedOffer.decision.intent,'human_request');
  const semanticHandoffRouter=new IntentRouter({classify:async()=>({decision:providerDecision({intent:'human_request',confidence:.94,speech_act:'handoff',answer_type:'handoff',conversation_goal:'speak_to_human',recommended_action:'request_handoff'}),attempts:[]})});
  const semanticHandoff=await semanticHandoffRouter.route('i need someone from your team','en',{});assert.equal(semanticHandoff.decision.intent,'human_request');
  const cancelled=await router.route('i not need human help','en',{});assert.equal(cancelled.decision.intent,'cancel_handoff');assert.equal(AgentPolicy.decide(cancelled.decision,'handoff').kind,'action');
  const rejected=await router.route('please help with my order','en',{});assert.equal(rejected.decision.intent,'support');
  const correction=await router.route('this not iphone 12','en',{});assert.equal(correction.decision.intent,'product_search');
  assert.deepEqual(correction.decision.product_mentions,['iphone 12']);
  assert.ok(['CUSTOMER_PRODUCT_CORRECTION','PROVIDER_CLASSIFICATION','SEMANTIC_PRODUCT_REQUEST'].includes(correction.decision.reason_code));
  const storeProduct=await router.route('there is any i phones your store?','en',{});assert.equal(storeProduct.decision.intent,'product_search');
  assert.equal(storeProduct.decision.lookup_mode,'collection');
  assert.ok(storeProduct.decision.product_mentions.length >= 1);
  const broadPhones=await router.route('can you give me details about i phones?','en',{});
  assert.equal(broadPhones.decision.intent,'product_search');
  assert.equal(broadPhones.decision.lookup_mode,'collection');
  assert.equal(broadPhones.decision.entity_type,'category');
  const specificIphone=await router.route('can you give me details about i phone 15?','en',{});
  assert.equal(specificIphone.decision.lookup_mode,'specific');
  const viewStandPrice=await router.route('can i know price about ViewStand Foldable','en',{});assert.equal(viewStandPrice.decision.intent,'product_search');
  assert.deepEqual(viewStandPrice.decision.product_mentions,['viewstand foldable']);
  const iphonePrice=await router.route('can i know price details iphone 12?','en',{});assert.deepEqual(iphonePrice.decision.product_mentions,['iphone 12']);
  const watchesProvider=new IntentRouter({classify:async()=>({decision:providerDecision({intent:'out_of_scope',confidence:.9,speech_act:'question',answer_type:'general'}),attempts:[]})});
  const watches=await watchesProvider.route('What watches do you have?','en',{});
  assert.equal(watches.decision.intent,'product_search');
  assert.equal(watches.decision.lookup_mode,'collection');
  assert.equal(watches.decision.entity_type,'category');
  assert.deepEqual(watches.decision.product_mentions,['watches']);
  assert.equal(watches.decision.reason_code,'SEMANTIC_COMMERCE_RECOVERY');
  const airPodsPrice=await watchesProvider.route('How much are AirPods Pro?','en',{});
  assert.equal(airPodsPrice.decision.intent,'product_search');
  assert.equal(airPodsPrice.decision.answer_type,'price');
  assert.equal(airPodsPrice.decision.lookup_mode,'specific');
  assert.deepEqual(airPodsPrice.decision.product_mentions,['airpods pro']);
  const arbitraryCollection=await watchesProvider.route('Do you have nebula lanterns?','en',{});
  assert.equal(arbitraryCollection.decision.lookup_mode,'collection');
  assert.deepEqual(arbitraryCollection.decision.product_mentions,['nebula lanterns']);
  const collectionRouter=new IntentRouter({classify:async()=>({decision:providerDecision({intent:'product_search',answer_type:'product_details',scope:'summary',product_mentions:['Apple'],entity_type:'brand',lookup_mode:'collection',canonical_query:'Which Apple products are available?'}),attempts:[]})});
  const collection=await collectionRouter.route('there is any apple products?','en',{});assert.equal(collection.decision.lookup_mode,'collection');assert.equal(collection.decision.entity_type,'brand');
  const factualHelpRouter=new IntentRouter({classify:async()=>({decision:providerDecision({intent:'social',confidence:.91,speech_act:'help_request',answer_type:'general',product_mentions:[],canonical_query:null,casual_reply:'Of course, I can help.'}),attempts:[]})});
  const factualHelp=await factualHelpRouter.route('can i know details about i phone 14?','en',{});
  assert.equal(factualHelp.decision.intent,'product_search','Factual product request was incorrectly routed to social.');
  assert.equal(factualHelp.decision.answer_type,'product_details');
  assert.deepEqual(factualHelp.decision.product_mentions,['iphone 14']);
  assert.equal(factualHelp.decision.reason_code,'FACTUAL_REQUEST_OVERRIDES_SOCIAL');
  const staleSupportRouter=new IntentRouter({classify:async()=>({decision:providerDecision({intent:'support',confidence:.96,speech_act:'question',answer_type:'support',product_mentions:['AirPods Pro'],canonical_query:'What support is available?'}),attempts:[]})});
  const freshDetails=await staleSupportRouter.route('give me more details about AirPods Pro','en',{previous_semantic_state:{intent:'support',answer_type:'warranty'}});
  assert.equal(freshDetails.decision.intent,'product_search','A stale support context overrode a current product-details request.');
  assert.equal(freshDetails.decision.answer_type,'product_details');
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

verifyConversationRouting().then(verifyNullPreviewSafety).then(()=>console.log('Agent conversation regression passed: natural casual routing, semantic follow-ups, safe handoff decisions, active-product resolution, repetition protection, and null-preview safety.')).catch(error=>{console.error(error);process.exit(1);});
