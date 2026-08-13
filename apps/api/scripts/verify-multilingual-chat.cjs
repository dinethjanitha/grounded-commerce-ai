const assert=require('node:assert/strict');
const {detectCustomerLocale,languageInstruction}=require('@ai-saas/shared');
const {IntentRouter}=require('../dist/modules/assistant/intent-router.js');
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
  const router=new IntentRouter({classify:async()=>{throw new Error('Provider should not be called for deterministic multilingual signals.')}});
  assert.equal((await router.route('வணக்கம்','ta')).decision.intent,'greeting');
  assert.equal((await router.route('Vanakkam','ta-Latn')).decision.intent,'greeting');
  assert.equal((await router.route('bohoma istuti','si-Latn')).decision.intent,'thanks');
  assert.equal((await router.route('I want to connect with human','en')).decision.intent,'human_request');
  assert.equal((await router.route('i want to connect wit human','en')).decision.intent,'human_request');
  assert.equal((await router.route('hi oyata kohomada?','en')).decision.intent,'social');
  const request={template_version:'4.3.0',system_safety_policy:'Use supplied evidence only.',user_query:'mata details denna',brand_context:{name:'Store'},evidence_blocks:[],evidence_references:[],allowed_response_schema:'GroundedResponse',product_card_rules:[],citation_rules:[],fallback_rules:[],locale:'si-Latn',channel:'web',state:'supported'};
  const body=buildOpenRouterRequest(request,'test/model',200);const system=body.messages[0].content;
  assert.match(system,/Romanized Sinhala/);assert.match(system,/Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly/);
  assert.match(languageInstruction('ta-Latn'),/Romanized Tamil/);
  assert.match(orchestratorSource,/if\(operationalOutcome==='generation_failure'\)\{kind='clarification';grounded=null;references=\[\];message=localized\[style\]\.unavailable;\}/);
  assert.doesNotMatch(widgetWorkspaceSource,/public_config:\{\.\.\.item\.public_config/);
  assert.match(widgetWorkspaceSource,/public_config:\{assistant_name:item\.public_config\.assistant_name,default_locale:defaultLocale,supported_locales:locales,theme:item\.public_config\.theme\}/);
  assert.match(localeMigration,/\[A-Za-z\]\{4\}/);
  assert.match(customerLocaleMigration,/conversation_customers_locale_check/);
  assert.match(customerLocaleMigration,/\[A-Za-z\]\{4\}/);
  console.log('Multilingual chat verification passed: English, Sinhala, Romanized Sinhala, Tamil, and Romanized Tamil.');
}
main().catch(error=>{console.error(error);process.exit(1)});
