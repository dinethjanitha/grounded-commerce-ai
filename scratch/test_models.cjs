require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });

async function testModel(model) {
  console.log(`Testing model: ${model}...`);
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Say hello in 5 words.' }],
        max_tokens: 50,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      console.log(`❌ Model ${model} failed with status ${res.status}:`, data);
    } else {
      console.log(`✔ Model ${model} succeeded:`, data.choices?.[0]?.message?.content);
      console.log('Usage:', data.usage);
    }
  } catch (err) {
    console.log(`❌ Model ${model} error:`, err.message);
  }
}

async function run() {
  await testModel(process.env.OPENROUTER_PRIMARY_MODEL);
  await testModel(process.env.OPENROUTER_COMPLEX_MODEL);
  await testModel(process.env.OPENROUTER_FALLBACK_MODEL);
}

run();
