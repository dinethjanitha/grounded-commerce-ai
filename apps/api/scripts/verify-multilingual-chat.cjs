const assert=require('node:assert/strict');
const {detectCustomerLocale,detectRequestedLocale,hasLanguageSignal,languageInstruction,resolveSecondaryLocale,responseLanguageInstruction}=require('@ai-saas/shared');
const {IntentRouter}=require('../dist/modules/assistant/intent-router.js');
const {planRetrievalQuery}=require('../dist/modules/assistant/retrieval-query-planner.js');
const {repairGeneratedLanguage,localeForSemanticLanguageStyle}=require('../dist/modules/assistant/agent-orchestrator.js');
const {buildOpenRouterRequest}=require('../dist/modules/generation/generation.provider.js');
const orchestratorSource=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/modules/assistant/agent-orchestrator.ts'),'utf8');
const widgetWorkspaceSource=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../dashboard/src/components/tenant/widget-installation-workspace.tsx'),'utf8');
const localeMigration=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../../packages/shared/src/db/migrations/0055_conversation_locale_script_tags.sql'),'utf8');
const customerLocaleMigration=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../../packages/shared/src/db/migrations/0056_conversation_customer_locale_script_tags.sql'),'utf8');

async function main(){
  const cases=[
    ['ඔයාට මේ product එක ගැන විස්තර කියන්න පුළුවන්ද?','si','sinhala_script'],
    ['mata me product eka gana details kiyanna puluwanda','si-Latn','sinhala_romanized'],
    ['இந்த product விலை என்ன?','ta','tamil_script'],
    ['enakku intha product oda vilai sollunga','ta-Latn','tamil_romanized'],
    ['Can you show the product details?','en','english'],
  ];
  for(const [message,locale,style] of cases){const detected=detectCustomerLocale(message,'en');assert.equal(detected.locale,locale);assert.equal(detected.style,style);}
  assert.equal(detectCustomerLocale('meka price','en').locale,'si-Latn');
  assert.equal(detectCustomerLocale('meke price eka kiyada','en').locale,'si-Latn');
  assert.equal(detectCustomerLocale('meke wisthara monawada','en').locale,'si-Latn');
  assert.equal(detectCustomerLocale('intha price','en').locale,'ta-Latn');
  assert.equal(detectRequestedLocale('Singlish walin kiyanna'),'si-Latn');
  assert.equal(detectRequestedLocale('Can you talk in Singlish?'),'si-Latn');
  assert.equal(detectRequestedLocale('Singlish please'),'si-Latn');
  assert.equal(detectRequestedLocale('singlish'),'si-Latn');
  assert.equal(detectRequestedLocale('tanglish please'),'ta-Latn');
  assert.equal(detectRequestedLocale('tanglish la sollunga'),'ta-Latn');
  const providerDecisions={
    'Vanakkam':{intent:'greeting',answer_type:'general'},
    'bohoma istuti':{intent:'thanks',answer_type:'general'},
    'hi oyata kohomada?':{intent:'social',answer_type:'general'},
    'meka gana mata ona AeroBuds Pro':{intent:'product_search',answer_type:'product_details',product_mentions:['AeroBuds Pro']},
    'product eka gana details ona':{intent:'product_search',answer_type:'product_details'},
    'warrenty ekak tiyanwda mekata?':{intent:'support',answer_type:'warranty'},
    'AeroBuds warranty ekak tiynw d me product ekata?':{intent:'support',answer_type:'warranty',product_mentions:['AeroBuds']},
  };
  const router=new IntentRouter({classify:async(message)=>({decision:{...providerDecisions[message]||{intent:'out_of_scope',answer_type:'general'},confidence:.95,route:'provider',reason_code:'PROVIDER_CLASSIFICATION',product_mentions:providerDecisions[message]?.product_mentions||[],requested_locale:null},attempts:[]})});
  assert.equal((await router.route('வணக்கம்','ta')).decision.intent,'greeting');
  assert.equal((await router.route('Vanakkam','ta-Latn')).decision.intent,'greeting');
  assert.equal((await router.route('bohoma istuti','si-Latn')).decision.intent,'thanks');
  assert.equal((await router.route('I want to connect with human','en')).decision.intent,'human_request');
  assert.equal((await router.route('i want to connect wit human','en')).decision.intent,'human_request');
  assert.equal((await router.route('hi oyata kohomada?','en')).decision.intent,'social');
  assert.equal((await router.route('meka gana mata ona AeroBuds Pro','si-Latn')).decision.answer_type,'product_details');
  assert.equal((await router.route('product eka gana details ona','si-Latn')).decision.answer_type,'product_details');
  assert.equal((await router.route('warrenty ekak tiyanwda mekata?','si-Latn')).decision.answer_type,'warranty');
  assert.equal((await router.route('AeroBuds warranty ekak tiynw d me product ekata?','si-Latn')).decision.answer_type,'warranty');
  assert.equal((await router.route('can you use pls english language?','si-Latn')).decision.intent,'language_change');
  assert.equal((await router.route('Singlish walin kiyanna','en')).decision.intent,'language_change');
  assert.equal((await router.route('Singlish walin kiyanna','en')).decision.requested_locale,'si-Latn');
  assert.equal((await router.route('Can you talk in Singlish?','en')).decision.intent,'language_change');
  assert.equal((await router.route('Can you talk in Singlish?','en')).decision.requested_locale,'si-Latn');
  assert.equal((await router.route('tanglish please','en')).decision.intent,'language_change');
  assert.equal((await router.route('tanglish please','en')).decision.requested_locale,'ta-Latn');
  const activeContext={authority:'customer_context_only',active_product:{knowledge_item_id:'10000000-0000-4000-8000-000000000001',name:'AeroBuds Pro',sku:'NS-AUDIO-100'}};
  assert.match(planRetrievalQuery('warrenty ekak tiyanwda mekata?','support',activeContext),/^AeroBuds Pro NS-AUDIO-100 warranty guarantee repair returns support policy/);
  assert.match(planRetrievalQuery('price eka kiyada?','product_search',activeContext,'price'),/^AeroBuds Pro NS-AUDIO-100 price sale price discount/);
  assert.equal(planRetrievalQuery('tell me about ViewStand','product_search',activeContext,'product_details',['ViewStand']),'tell me about ViewStand');
  const multiBrandQuery = planRetrievalQuery('do you have Nike or Adidas shoes?', 'product_search', { authority: 'customer_context_only' }, 'availability', ['Nike', 'Adidas'], 'summary', null, 'collection', 'brand');
  assert.match(multiBrandQuery, /^Nike Adidas brand products available catalog options/);
  const compareQuery = planRetrievalQuery('compare with Samsung S24', 'product_comparison', activeContext, 'comparison', ['Samsung S24']);
  assert.match(compareQuery, /^AeroBuds Pro NS-AUDIO-100 Samsung S24 compare comparison specifications differences/);
  const availQuery = planRetrievalQuery('Nike Air Max in stock?', 'product_search', { authority: 'customer_context_only' }, 'availability', ['Nike Air Max']);
  assert.match(availQuery, /^Nike Air Max availability stock/);
  const request={template_version:'4.3.0',system_safety_policy:'Use supplied evidence only.',user_query:'mata details denna',brand_context:{name:'Store'},evidence_blocks:[],evidence_references:[],allowed_response_schema:'GroundedResponse',product_card_rules:[],citation_rules:[],fallback_rules:[],locale:'si-Latn',channel:'web',state:'supported'};
  const body=buildOpenRouterRequest(request,'test/model',200);const system=body.messages[0].content;
  assert.match(system,/Romanized Sinhala/);assert.match(system,/Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly/);
  assert.match(languageInstruction('ta-Latn'),/Romanized Tamil/);
  assert.equal(hasLanguageSignal('AeroBuds Pro is a wireless earbud set priced at 79.99 USD.','si-Latn'),false);
  assert.equal(hasLanguageSignal('AeroBuds Pro gana thahawuru details: mila 79.99 USD.','si-Latn'),true);
  const repaired=repairGeneratedLanguage({template_version:'4.3.0',state:'partially_supported',answer:'I found verified information, but the answer service is temporarily unavailable.',product_cards:[{name:'AeroBuds Pro',sku:'NS-AUDIO-100',price:'89.99',sale_price:'79.99',currency:'USD',availability:'in stock',image_url:null,product_url:'https://shop.example.com/products/aerobuds-pro',category:'Audio',source_reference:'e1',buy_enabled:true,warnings:[]}],citations:[{reference_id:'e1',label:'AeroBuds Pro',source_title:'AeroBuds Pro',page:null}],fallback:{code:'PROVIDER_UNAVAILABLE',message:'I found verified information, but the answer service is temporarily unavailable.',handoff:false},handoff:false},'si-Latn','sinhala_romanized');
  assert.match(repaired.answer,/thahawuru product details/i);
  assert.equal(repaired.product_cards.length,1);
  assert.equal(repaired.citations.length,1);
  assert.equal(repaired.fallback.message,'Danata current details check karanna bari una. Tikakin aye try karanna.');
  const mixedRepaired=repairGeneratedLanguage({template_version:'4.3.0',state:'supported',answer:'AeroBuds Pro is in stock.',product_cards:[{name:'AeroBuds Pro',sku:'NS-AUDIO-100',price:'79.99',sale_price:null,currency:'USD',availability:'in stock',image_url:null,product_url:null,category:'Audio',source_reference:'e1',buy_enabled:true,warnings:[]}],citations:[{reference_id:'e1',label:'AeroBuds Pro',source_title:'AeroBuds Pro',page:null}],fallback:null,handoff:false},'si-Latn','sinhala_romanized','product_details','mixed');
  assert.equal(mixedRepaired.answer,'AeroBuds Pro is in stock.');
  assert.equal(localeForSemanticLanguageStyle('mixed'),'si-Latn');
  assert.equal(localeForSemanticLanguageStyle('mixed','ta-Latn'),'ta-Latn');
  assert.equal(localeForSemanticLanguageStyle('mixed','ta'),'ta-Latn');
  assert.equal(localeForSemanticLanguageStyle('mixed','en'),'si-Latn');
  assert.equal(localeForSemanticLanguageStyle('sinhala_romanized'),'si-Latn');
  assert.equal(localeForSemanticLanguageStyle('tamil_romanized'),'ta-Latn');
  assert.equal(localeForSemanticLanguageStyle('sinhala_script'),'si');
  assert.equal(localeForSemanticLanguageStyle('tamil_script'),'ta');
  assert.equal(localeForSemanticLanguageStyle('english'),'en');
  assert.equal(localeForSemanticLanguageStyle('unknown'),null);
  assert.equal(resolveSecondaryLocale({ primaryLocale: 'si-Latn', configuredSecondary: 'si-Latn', defaultLocale: 'en' }), 'en');
  assert.equal(resolveSecondaryLocale({ primaryLocale: 'si', configuredSecondary: 'si-Latn', defaultLocale: 'en' }), 'en');
  assert.equal(resolveSecondaryLocale({ primaryLocale: 'ta-Latn', configuredSecondary: 'si-Latn', defaultLocale: 'en' }), 'en');
  assert.equal(resolveSecondaryLocale({ primaryLocale: 'ta', configuredSecondary: 'si-Latn', defaultLocale: 'en' }), 'en');
  assert.equal(resolveSecondaryLocale({ primaryLocale: 'en', configuredSecondary: 'si-Latn', defaultLocale: 'en' }), null);
  assert.equal(resolveSecondaryLocale({ primaryLocale: 'en', configuredSecondary: 'ta-Latn', defaultLocale: 'en' }), null);
  const englishMixedPrompt = responseLanguageInstruction({ locale: 'en', mode: 'mixed', secondaryLocale: 'si' });
  assert.match(englishMixedPrompt, /Reply naturally in English/);
  assert.doesNotMatch(englishMixedPrompt, /Sinhala|Tamil|blend/i);
  const dynamicMixedPrompt = responseLanguageInstruction({ locale: 'si-Latn', mode: 'mixed' });
  assert.match(dynamicMixedPrompt, /Reply in natural Sri Lankan Singlish/);
  assert.match(dynamicMixedPrompt, /Also blend in English/);
  assert.match(orchestratorSource,/resolveSecondaryLocale/);
  assert.doesNotMatch(orchestratorSource,/OyÄ|Oyā/);
  assert.match(orchestratorSource,/if\(style==='mixed'\)return detectedLocale==='ta'\|\|detectedLocale==='ta-Latn'\?'ta-Latn':'si-Latn';/);
  assert.match(orchestratorSource,/if\(style==='english'\|\|languageMode==='mixed'\)return response;/);
  assert.match(orchestratorSource,/planRetrievalQuery\(input\.message,routed\.decision\.intent,customerContext,routed\.decision\.answer_type,routed\.decision\.product_mentions,routed\.decision\.scope,routed\.decision\.canonical_query,routed\.decision\.lookup_mode,routed\.decision\.entity_type\)/);
  assert.match(orchestratorSource,/if\(operationalOutcome==='generation_failure'\)\{kind='clarification';grounded=null;references=\[\];message=localized\[style\]\.unavailable;\}/);
  assert.match(orchestratorSource,/detected\.confidence>=0\.7/);
  assert.doesNotMatch(widgetWorkspaceSource,/public_config:\{\.\.\.item\.public_config/);
  assert.match(widgetWorkspaceSource,/public_config:\{assistant_name:item\.public_config\.assistant_name,default_locale:defaultLocale,supported_locales:locales,theme:item\.public_config\.theme\}/);
  assert.match(localeMigration,/\[A-Za-z\]\{4\}/);
  assert.match(customerLocaleMigration,/conversation_customers_locale_check/);
  assert.match(customerLocaleMigration,/\[A-Za-z\]\{4\}/);
  console.log('Multilingual chat verification passed: English, Sinhala, Romanized Sinhala, Tamil, and Romanized Tamil.');
}
main().catch(error=>{console.error(error);process.exit(1)});
