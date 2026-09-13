require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const { RetrievalService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/retrieval/retrieval.service.js');
const { buildOpenRouterRequest } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/generation/generation.provider.js');

async function testPro() {
  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';
  const prepared = await RetrievalService.prepare(
    tenantId,
    {
      query: 'give me details about i phone 15',
      retrievalQuery: 'give me details about i phone 15',
      answerType: 'product_details',
      requestScope: 'summary',
      responseStyle: { tone: 'friendly', length: 'balanced', objective: 'assist' },
      channel: 'playground',
      locale: 'en',
      brandName: 'Test Brand',
      tenantId,
    },
    'req-debug'
  );

  const reqBody = buildOpenRouterRequest(prepared.request, 'google/gemini-2.5-pro', 1200);

  console.log('Sending request to OpenRouter with model google/gemini-2.5-pro...');
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(reqBody),
  });

  console.log('Status:', res.status);
  const raw = await res.json();
  console.log('Response:', JSON.stringify(raw, null, 2));
}

testPro().catch(console.error);
