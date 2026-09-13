require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { RetrievalService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/retrieval/retrieval.service.js');
const { createGenerationProvider } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.provider.js');
const { finalizeGeneratedResponse } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.validation.js');

async function main() {
  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';
  const decision = {
    intent: 'product_search',
    confidence: 1,
    route: 'provider',
    reason_code: 'SEMANTIC_COLLECTION_REQUEST',
    speech_act: 'wellbeing',
    answer_type: 'product_details',
    scope: 'summary',
    customer_name: null,
    casual_reply: "I'm doing well, thank you for asking! How are you?",
    canonical_query: 'iphones products available in the catalog',
    product_mentions: ['iphones'],
    entity_type: 'category',
    lookup_mode: 'collection',
    requested_locale: null,
    conversation_goal: 'get_information',
    requested_information: ['available iPhones'],
    missing_information: [],
    recommended_action: 'search_knowledge',
    language_style: 'english'
  };

  const res = await RetrievalService.prepare(tenantId, {
    query: 'how are you? there is any iphones?',
    retrievalQuery: 'iphones products available in the catalog',
    answerType: decision.answer_type,
    requestScope: decision.scope,
    responseStyle: { tone: 'friendly', length: 'balanced', objective: 'assist' },
    channel: 'playground',
    locale: 'en',
    brandName: 'Test Brand',
    tenantId,
    productMentions: decision.product_mentions,
    lookupMode: decision.lookup_mode,
    entityType: decision.entity_type
  }, 'req-test');

  console.log('Outcome:', res.request.resolution_context.outcome);
  console.log('Exact match:', res.request.resolution_context.exact_match);

  const provider = createGenerationProvider();
  const genResult = await provider.generate(res.request, 'primary', {});
  console.log('\n--- Model Output ---');
  console.log('Answer:', genResult.output.answer);
  console.log('Citations:', genResult.output.citations);

  const finalized = finalizeGeneratedResponse(genResult.output, res.request, res.preview);
  console.log('\n--- Finalized ---');
  console.log('Final Answer:', finalized.answer);

  process.exit(0);
}

main().catch(console.error);
