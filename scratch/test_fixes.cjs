require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { RetrievalService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/retrieval/retrieval.service.js');
const { createGenerationProvider } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.provider.js');
const { finalizeGeneratedResponse } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.validation.js');
const { evaluateResponseQuality } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/response-quality.js');

async function testTurn(title, input) {
  console.log(`\n======================================================`);
  console.log(`Testing: ${title}`);
  console.log(`======================================================`);

  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';
  const prepared = await RetrievalService.prepare(
    tenantId,
    {
      query: input.query,
      retrievalQuery: input.retrievalQuery || input.query,
      answerType: 'product_details',
      requestScope: 'summary',
      responseStyle: { tone: 'friendly', length: 'balanced', objective: 'assist' },
      channel: 'playground',
      locale: 'en',
      brandName: 'Test Brand',
      tenantId,
      conversationContext: input.context ? {
        summary_version: 'conversation-summary-v1',
        summary: null,
        recent_turns: input.context,
        token_estimate: 200,
        authority: 'customer_context_only'
      } : undefined
    },
    'req-debug'
  );

  console.log('Evidence count:', prepared.request.evidence_blocks.length);
  prepared.request.evidence_blocks.forEach((eb, idx) => {
    console.log(`[Evidence ${idx}] (${eb.source_type}) ${eb.reference_id}: ${eb.content.slice(0, 120).replace(/\n/g, ' ')}...`);
  });

  const provider = createGenerationProvider();
  const genResult = await provider.generate(prepared.request, 'primary', {});
  console.log('\n--- Model Output ---');
  console.log('Answer:', genResult.output.answer);
  console.log('Citations:', genResult.output.citations);

  try {
    const finalized = finalizeGeneratedResponse(genResult.output, prepared.request, prepared.preview);
    console.log('\n✔ finalizeGeneratedResponse PASSED!');
    console.log('Final Answer:', finalized.answer);

    const quality = evaluateResponseQuality(prepared.request, finalized);
    console.log('\n--- Quality Evaluation ---');
    console.log('Decision:', quality.decision);
    console.log('Score:', quality.score);
    console.log('Failure codes:', quality.failure_codes);
    console.log('Checks:', quality.checks);
    if (quality.decision === 'pass') {
      console.log('>>> SUCCESS! Turn passed with zero issues.');
    } else {
      console.log('>>> QUALITY REJECTED:', quality.failure_codes);
    }
  } catch (err) {
    console.log('\n❌ FAILED with error:', err.message);
  }
}

async function run() {
  // Turn 1: "how are you? there is any iphones?"
  await testTurn('Turn 1: "how are you? there is any iphones?"', {
    query: 'how are you? there is any iphones?',
    retrievalQuery: 'iphones products available in the catalog',
    productMentions: ['iphones'],
    lookupMode: 'collection',
    entityType: 'category',
  });

  // Turn 2: "give me details about i phone 15"
  await testTurn('Turn 2: "give me details about i phone 15"', {
    query: 'give me details about i phone 15',
    context: [
      { role: 'customer', content: 'how are you? there is any iphones?' },
      { role: 'assistant', content: "I'm doing well, thank you! We have the iPhone 15 available. Would you like to know more about it?" }
    ]
  });

  // Turn 3: "yes that product"
  await testTurn('Turn 3: "yes that product"', {
    query: 'yes that product',
    retrievalQuery: 'iPhone 15 APPLE-IPHONE-15 product details specifications features yes that product',
    context: [
      { role: 'customer', content: 'how are you? there is any iphones?' },
      { role: 'assistant', content: "I'm doing well, thank you! We have the iPhone 15 available. Would you like to know more about it?" },
      { role: 'customer', content: 'give me details about i phone 15' },
      { role: 'assistant', content: 'The iPhone 15 is available for $799.00 USD and is currently in stock.' }
    ]
  });

  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
