const path = require('node:path');
require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { RetrievalService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/retrieval/retrieval.service.js');
const { createGenerationProvider } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.provider.js');
const { finalizeGeneratedResponse } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.validation.js');
const { evaluateResponseQuality } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/response-quality.js');

async function testTurn(query, prevContext = null) {
  console.log(`\n======================================================`);
  console.log(`Testing Query: "${query}"`);
  console.log(`======================================================`);

  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';
  const prepared = await RetrievalService.prepare(
    tenantId,
    {
      query,
      retrievalQuery: query,
      answerType: 'product_details',
      requestScope: 'summary',
      responseStyle: { tone: 'friendly', length: 'balanced', objective: 'assist' },
      channel: 'playground',
      locale: 'en',
      brandName: 'Test Brand',
      tenantId,
      conversationContext: prevContext ? {
        summary_version: 'conversation-summary-v1',
        summary: null,
        recent_turns: prevContext,
        token_estimate: 200,
        authority: 'customer_context_only'
      } : undefined
    },
    'req-debug'
  );

  console.log('Evidence count:', prepared.request.evidence_blocks.length);
  prepared.request.evidence_blocks.forEach((eb, idx) => {
    console.log(`Evidence [${idx}] (${eb.source_type}) ${eb.reference_id}: ${eb.content.slice(0, 150)}...`);
  });
  console.log('Product cards in preview:', prepared.preview.product_cards.map(c => `${c.name} (${c.price} ${c.currency})`));

  const provider = createGenerationProvider();
  console.log('\nCalling OpenRouter generation...');
  const genResult = await provider.generate(prepared.request, 'primary', {});
  console.log('\n--- Raw Provider Output ---');
  console.log(JSON.stringify(genResult.output, null, 2));

  try {
    const finalized = finalizeGeneratedResponse(genResult.output, prepared.request, prepared.preview);
    console.log('\n✔ finalizeGeneratedResponse PASSED:');
    console.log('Answer:', finalized.answer);
    console.log('Citations:', finalized.citations);

    const quality = evaluateResponseQuality(prepared.request, finalized);
    console.log('\n--- Quality Evaluation ---');
    console.log('Decision:', quality.decision);
    console.log('Score:', quality.score);
    console.log('Failure codes:', quality.failure_codes);
    console.log('Checks:', quality.checks);
  } catch (err) {
    console.log('\n❌ finalizeGeneratedResponse FAILED with error:');
    console.log(err.message);
  }
}

async function run() {
  // Test 1: "how are you? there is any iphones?"
  await testTurn('how are you? there is any iphones?');

  // Test 2: "give me details about i phone 15"
  await testTurn('give me details about i phone 15', [
    { role: 'customer', content: 'how are you? there is any iphones?' },
    { role: 'assistant', content: 'We have iPhone 12 and iPhone 15 available.' }
  ]);
}

run().catch(console.error);
