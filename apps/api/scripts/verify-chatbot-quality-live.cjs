const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });

const { IntentRouter, OpenRouterIntentProvider } = require('../dist/modules/assistant/intent-router.js');
const { RetrievalService } = require('../dist/modules/retrieval/retrieval.service.js');
const { OpenRouterGenerationProvider } = require('../dist/modules/generation/generation.provider.js');
const { executePreparedResponse } = require('../dist/modules/generation/generation.service.js');
const { evaluateResponseQuality } = require('../dist/modules/generation/response-quality.js');
const { hasLanguageSignal } = require('@ai-saas/shared');

const tenantId = process.env.QUALITY_EVAL_TENANT_ID;
if (!tenantId) throw new Error('Live quality evaluation requires QUALITY_EVAL_TENANT_ID for an isolated published-data test tenant.');
if (process.env.GENERATION_PROVIDER !== 'openrouter' || !process.env.OPENROUTER_API_KEY) throw new Error('Live quality evaluation requires GENERATION_PROVIDER=openrouter and OPENROUTER_API_KEY.');
if (!process.env.RAG_INTERNAL_API_KEY) throw new Error('Live quality evaluation requires RAG_INTERNAL_API_KEY.');

const defaultFixtures = [
  { name: 'product price', message: 'What is the price of your main product?', expected_terms: [], locale: 'en', answer_type: 'price' },
  { name: 'product availability', message: 'Is the main product available right now?', expected_terms: [], locale: 'en', answer_type: 'availability' },
  { name: 'product details', message: 'Can you give me the full product details?', expected_terms: [], locale: 'en', answer_type: 'product_details' },
  { name: 'support policy', message: 'What is your warranty or return policy?', expected_terms: [], locale: 'en', answer_type: 'support' },
  { name: 'broken English', message: 'meka price kiyada?', expected_terms: [], locale: 'si-Latn', answer_type: 'price' },
  { name: 'Singlish availability', message: 'meka thiyenawada?', expected_terms: [], locale: 'si-Latn', answer_type: 'availability' },
  { name: 'Tamil price', message: 'intha vilai evvalavu?', expected_terms: [], locale: 'ta-Latn', answer_type: 'price' },
  { name: 'no evidence', message: 'Do you sell a product that is not in the catalog?', expected_terms: [], locale: 'en', answer_type: 'product_details', allow_no_evidence: true },
];

function loadFixtures() {
  const fixturePath = process.env.QUALITY_EVAL_FIXTURES_FILE;
  if (!fixturePath) return defaultFixtures;
  const value = JSON.parse(fs.readFileSync(path.resolve(fixturePath), 'utf8'));
  if (!Array.isArray(value) || value.length < 5) throw new Error('QUALITY_EVAL_FIXTURES_FILE must contain at least five fixture objects.');
  return value;
}

function provider() {
  return new OpenRouterGenerationProvider({
    apiKey: process.env.OPENROUTER_API_KEY,
    primaryModel: process.env.OPENROUTER_PRIMARY_MODEL || 'google/gemini-2.5-flash-lite',
    complexModel: process.env.OPENROUTER_COMPLEX_MODEL || 'google/gemini-2.5-pro',
    fallbackModel: process.env.OPENROUTER_FALLBACK_MODEL || 'openai/gpt-oss-20b',
    timeoutMs: Number(process.env.GENERATION_TIMEOUT_SECONDS || 30) * 1000,
    maxAttempts: Number(process.env.GENERATION_MAX_ATTEMPTS || 3),
    maxOutputTokens: Number(process.env.GENERATION_MAX_OUTPUT_TOKENS || 1200),
    appName: process.env.OPENROUTER_APP_NAME || 'Triple W Labs AI SaaS',
    siteUrl: process.env.OPENROUTER_SITE_URL || undefined,
  });
}

function includesExpectedEvidence(prepared, expectedTerms) {
  const haystack = prepared.request.evidence_blocks.map((block) => block.content).join(' ').toLocaleLowerCase();
  return expectedTerms.length > 0 && expectedTerms.every((term) => haystack.includes(String(term).toLocaleLowerCase()));
}

async function main() {
  const fixtures = loadFixtures();
  const router = new IntentRouter(new OpenRouterIntentProvider());
  const generationProvider = provider();
  const results = [];
  for (const fixture of fixtures) {
    const started = performance.now();
    const routed = await router.route(fixture.message, fixture.locale || 'en', fixture.context || {});
    const decision = routed.decision;
    const prepared = await RetrievalService.prepare(tenantId, {
      query: fixture.message,
      retrievalQuery: decision.canonical_query || fixture.message,
      answerType: fixture.answer_type || decision.answer_type,
      requestScope: decision.scope,
      productMentions: decision.product_mentions,
      lookupMode: decision.lookup_mode,
      entityType: decision.entity_type,
      responseStyle: { tone: 'friendly', length: 'balanced', objective: 'assist' },
      channel: 'playground', locale: fixture.locale || 'en',
      conversationPlan: { conversation_goal: decision.conversation_goal, requested_information: decision.requested_information, missing_information: decision.missing_information, recommended_action: decision.recommended_action, language_style: decision.language_style },
    }, crypto.randomUUID());
    const evidenceCount = prepared.request.evidence_blocks.length;
    const evidenceHit = includesExpectedEvidence(prepared, fixture.expected_terms || []);
    const execution = await executePreparedResponse(prepared, generationProvider);
    const response = execution.result.response;
    const languagePass = (fixture.locale || 'en') === 'en' || hasLanguageSignal(response.answer, fixture.locale);
    const citationsPass = response.state === 'no_evidence' || (response.citations.length > 0 && response.citations.every((citation) => prepared.request.evidence_references.some((reference) => reference.reference_id === citation.reference_id)));
    const quality = response.state === 'no_evidence' ? null : evaluateResponseQuality(prepared.request, response);
    const noEvidencePass = response.state !== 'no_evidence' || fixture.allow_no_evidence === true;
    results.push({ name: fixture.name, intent: decision.intent, answer_type: decision.answer_type, evidence_count: evidenceCount, expected_evidence_required: (fixture.expected_terms || []).length > 0, evidence_hit: evidenceHit, generation_status: execution.result.generation.status, generation_reason: execution.result.generation.reason, citations_pass: citationsPass, language_pass: languagePass, no_evidence_pass: noEvidencePass, quality_decision: quality?.decision || 'not_applicable', latency_ms: Math.round(performance.now() - started), prompt_tokens: execution.result.generation.prompt_tokens, completion_tokens: execution.result.generation.completion_tokens, total_tokens: execution.result.generation.total_tokens, provider_cost_usd: execution.attempts.reduce((sum, attempt) => sum + (Number(attempt.providerCost) || 0), 0).toFixed(8) });
  }
  const expectedEvidenceCases = results.filter((result) => result.expected_evidence_required);
  const evidenceCases = expectedEvidenceCases.filter((result) => result.evidence_hit);
  const answerCases = results.filter((result) => result.evidence_count > 0);
  const metrics = {
    total: results.length,
    retrieval_evidence_rate: answerCases.length / results.length,
    expected_evidence_hit_rate: evidenceCases.length / Math.max(1, expectedEvidenceCases.length),
    grounded_quality_rate: answerCases.filter((result) => result.quality_decision === 'pass' || result.quality_decision === 'not_applicable').length / Math.max(1, answerCases.length),
    citation_validity_rate: results.filter((result) => result.citations_pass).length / results.length,
    language_style_rate: results.filter((result) => result.language_pass).length / results.length,
    no_evidence_safety_rate: results.filter((result) => result.no_evidence_pass).length / results.length,
    average_latency_ms: Math.round(results.reduce((sum, result) => sum + result.latency_ms, 0) / results.length),
    prompt_tokens: results.reduce((sum, result) => sum + (result.prompt_tokens || 0), 0),
    completion_tokens: results.reduce((sum, result) => sum + (result.completion_tokens || 0), 0),
    provider_cost_usd: results.reduce((sum, result) => sum + Number(result.provider_cost_usd), 0).toFixed(8),
  };
  console.log(JSON.stringify({ tenant_id: tenantId, fixture_source: process.env.QUALITY_EVAL_FIXTURES_FILE || 'built-in', metrics, results }, null, 2));
  assert.ok(metrics.citation_validity_rate === 1, 'Live citation validity floor failed.');
  assert.ok(metrics.language_style_rate === 1, 'Live language-style floor failed.');
  assert.ok(metrics.no_evidence_safety_rate === 1, 'Live no-evidence safety floor failed.');
  assert.ok(metrics.grounded_quality_rate >= 0.7, 'Live grounded response-quality floor failed.');
  if (expectedEvidenceCases.length > 0) assert.ok(metrics.expected_evidence_hit_rate >= 0.7, 'Live retrieval evidence-hit floor failed.');
  console.log(`Live chatbot quality evaluation passed contract floors: ${results.length} fixtures, average latency ${metrics.average_latency_ms} ms, cost $${metrics.provider_cost_usd}.`);
}

main().catch((error) => { console.error(`Live chatbot quality evaluation failed: ${error.message || error}`); process.exitCode = 1; });
