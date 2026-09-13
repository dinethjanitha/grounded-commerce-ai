const path = require('node:path');
require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { RetrievalService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/retrieval/retrieval.service.js');
const { buildOpenRouterRequest } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.provider.js');
const { finalizeGeneratedResponse } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.validation.js');
const { evaluateResponseQuality } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/response-quality.js');

async function testWithFlashLite(query, prevTurns = []) {
  console.log(`\n======================================================`);
  console.log(`Testing with Flash-Lite: "${query}"`);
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
      conversationContext: prevTurns.length ? {
        summary_version: 'conversation-summary-v1',
        summary: null,
        recent_turns: prevTurns,
        token_estimate: 200,
        authority: 'customer_context_only'
      } : undefined
    },
    'req-debug'
  );

  const reqBody = buildOpenRouterRequest(prepared.request, 'google/gemini-2.5-flash-lite', 1200);

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(reqBody),
  });

  const raw = await res.json();
  const content = raw.choices?.[0]?.message?.content;
  console.log('\n--- Flash-Lite Raw Output ---');
  console.log(content);

  try {
    const parsed = JSON.parse(content);
    const finalized = finalizeGeneratedResponse(parsed, prepared.request, prepared.preview);
    console.log('\n✔ finalizeGeneratedResponse PASSED:');
    console.log('Answer:', finalized.answer);
    console.log('Citations:', finalized.citations);

    const quality = evaluateResponseQuality(prepared.request, finalized);
    console.log('\n--- Quality Evaluation ---');
    console.log('Decision:', quality.decision);
    console.log('Failure codes:', quality.failure_codes);
    console.log('Checks:', quality.checks);
  } catch (err) {
    console.log('\n❌ FAILED with error:', err.message);
  }
}

async function run() {
  // Turn 3: "how are you? there is any iphones?"
  await testWithFlashLite('how are you? there is any iphones?');

  // Turn 5: "give me details about i phone 15"
  await testWithFlashLite('give me details about i phone 15', [
    { role: 'customer', content: 'how are you? there is any iphones?' },
    { role: 'assistant', content: 'I found verified details. I could not prepare the full answer just now, but the product card and sources shown below are based only on verified data.' }
  ]);

  // Turn 7: "yes that product"
  await testWithFlashLite('yes that product', [
    { role: 'customer', content: 'how are you? there is any iphones?' },
    { role: 'assistant', content: 'I found verified details. I could not prepare the full answer just now, but the product card and sources shown below are based only on verified data.' },
    { role: 'customer', content: 'give me details about i phone 15' },
    { role: 'assistant', content: 'I found verified details. I could not prepare the full answer just now, but the product card and sources shown below are based only on verified data.' }
  ]);
}

run().catch(console.error);
