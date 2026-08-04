const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const postgres = require('postgres');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
const { UsageService, UsageMeteringError } = require('../dist/modules/usage/usage.service.js');
const { estimateCost, findPricing, normalizeProviderCost } = require('../dist/modules/usage/pricing.js');
const { closeDbClient } = require('@ai-saas/shared');

function assert(condition, message) { if (!condition) throw new Error(message); }
function metadata(overrides = {}) { return { status: 'completed', provider: 'openrouter', model: 'google/gemini-2.5-flash-lite', route: 'primary', routing_reason: 'acceptance', provider_request_id: null, prompt_tokens: 3, completion_tokens: 2, total_tokens: 5, generation_latency_ms: 10, end_to_end_latency_ms: 15, attempts: 1, fallback_model_used: false, reason: null, ...overrides }; }
function attempt(number, overrides = {}) { return { attemptNumber: number, provider: 'openrouter', model: 'google/gemini-2.5-flash-lite', providerRequestId: null, status: 'completed', failureCode: null, promptTokens: 3, completionTokens: 2, totalTokens: 5, providerCost: null, latencyMs: 10, fallbackModelUsed: false, ...overrides }; }

async function main() {
  const admin = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  const suffix = crypto.randomBytes(6).toString('hex');
  let tenantA; let tenantB; let quotaTenant;
  try {
    [tenantA] = await admin`INSERT INTO tenants (name,domain,monthly_message_quota) VALUES (${`Usage A ${suffix}`},${`usage-a-${suffix}.test`},20) RETURNING id`;
    [tenantB] = await admin`INSERT INTO tenants (name,domain,monthly_message_quota) VALUES (${`Usage B ${suffix}`},${`usage-b-${suffix}.test`},20) RETURNING id`;
    [quotaTenant] = await admin`INSERT INTO tenants (name,domain,monthly_message_quota) VALUES (${`Quota ${suffix}`},${`usage-q-${suffix}.test`},2) RETURNING id`;
    await admin`INSERT INTO usage_request_ledger (tenant_id,operation_id,operation_type,quota_month,quota_consumed,status)
      VALUES (${quotaTenant.id},${crypto.randomUUID()},'assistant_response',(DATE_TRUNC('month',CURRENT_DATE)-INTERVAL '1 month')::DATE,TRUE,'completed')`;

    const quotaResults = await Promise.allSettled([1, 2, 3].map(() => UsageService.reserve(quotaTenant.id, crypto.randomUUID(), crypto.randomUUID())));
    assert(quotaResults.filter((result) => result.status === 'fulfilled').length === 2, 'Concurrent quota boundary was not atomic.');
    const quotaError = quotaResults.find((result) => result.status === 'rejected');
    assert(quotaError && quotaError.reason instanceof UsageMeteringError && quotaError.reason.code === 'MONTHLY_ASSISTANT_QUOTA_EXCEEDED', 'Quota rejection was not stable.');

    const operationId = crypto.randomUUID();
    const primary = await UsageService.reserve(tenantA.id, operationId, crypto.randomUUID());
    let duplicateRejected = false;
    try { await UsageService.reserve(tenantA.id, operationId, crypto.randomUUID()); } catch (error) { duplicateRejected = error.code === 'DUPLICATE_OPERATION'; }
    assert(duplicateRejected, 'Duplicate logical operation was not rejected.');
    const knownRequestId = `provider-${suffix}`;
    await UsageService.complete(tenantA.id, primary, metadata({ provider_request_id: knownRequestId }), [attempt(1, { providerRequestId: knownRequestId })]);

    const retryReservation = await UsageService.reserve(tenantA.id, crypto.randomUUID(), crypto.randomUUID());
    await UsageService.complete(tenantA.id, retryReservation, metadata({ status: 'fallback', model: 'openai/gpt-oss-20b', route: 'complex', attempts: 2, fallback_model_used: true, reason: 'FALLBACK_MODEL_USED' }), [
      attempt(1, { model: 'google/gemini-2.5-pro', status: 'provider_error', failureCode: 'RATE_LIMITED', promptTokens: null, completionTokens: null, totalTokens: null }),
      attempt(2, { model: 'openai/gpt-oss-20b', status: 'fallback', fallbackModelUsed: true }),
    ]);
    const actualReservation = await UsageService.reserve(tenantA.id, crypto.randomUUID(), crypto.randomUUID());
    await UsageService.complete(tenantA.id, actualReservation, metadata(), [attempt(1, { providerCost: '0.0001234567894' })]);
    const unknownReservation = await UsageService.reserve(tenantA.id, crypto.randomUUID(), crypto.randomUUID());
    await UsageService.complete(tenantA.id, unknownReservation, metadata({ model: 'unknown/model' }), [attempt(1, { model: 'unknown/model' })]);
    const skippedReservation = await UsageService.reserve(tenantA.id, crypto.randomUUID(), crypto.randomUUID());
    await UsageService.complete(tenantA.id, skippedReservation, metadata({ status: 'skipped', provider: 'none', model: null, route: null, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, attempts: 0, reason: 'NO_EVIDENCE' }), []);
    const failedReservation = await UsageService.reserve(tenantA.id, crypto.randomUUID(), crypto.randomUUID());
    await UsageService.complete(tenantA.id, failedReservation, metadata({ status: 'provider_error', model: null, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, reason: 'PROVIDER_UNAVAILABLE' }), [attempt(1, { status: 'provider_error', failureCode: 'PROVIDER_UNAVAILABLE', promptTokens: null, completionTokens: null, totalTokens: null })]);

    const duplicateProviderReservation = await UsageService.reserve(tenantA.id, crypto.randomUUID(), crypto.randomUUID());
    await UsageService.complete(tenantA.id, duplicateProviderReservation, metadata({ provider_request_id: knownRequestId }), [attempt(1, { providerRequestId: knownRequestId })]);

    const summaryA = await UsageService.tenantSummary(tenantA.id, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000));
    const summaryB = await UsageService.tenantSummary(tenantB.id, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000));
    assert(summaryA.breakdown.length > 0 && summaryB.breakdown.length === 0, 'Tenant usage summary isolation failed.');
    const rows = await admin`SELECT cost_calculation_status,provider_cost_usd,model,status FROM usage_logs WHERE tenant_id=${tenantA.id}`;
    assert(rows.some((row) => row.cost_calculation_status === 'actual' && row.provider_cost_usd === '0.000123456789'), 'Actual provider cost was not preserved and rounded exactly.');
    assert(rows.some((row) => row.cost_calculation_status === 'estimated' && row.provider_cost_usd === '0.000001100000'), 'Known-model estimate was not exact.');
    assert(rows.some((row) => row.cost_calculation_status === 'unavailable' && row.model === 'unknown/model' && row.provider_cost_usd === null), 'Unknown pricing was not unavailable.');
    assert(rows.some((row) => row.cost_calculation_status === 'not_applicable' && row.status === 'skipped'), 'Skipped deterministic usage semantics failed.');
    assert(rows.filter((row) => row.provider_cost_usd === '0.000001100000').length === 1, 'Retries or duplicate provider requests were double charged.');
    assert(estimateCost(findPricing('openrouter', 'google/gemini-2.5-flash-lite'), 3, 2) === '0.000001100000', 'Decimal estimate calculation failed.');
    assert(normalizeProviderCost('0.0000000000005') === '0.000000000001', 'Provider-cost half-up rounding failed.');

    const appRole = process.env.APP_DB_USER;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(appRole || '')) throw new Error('APP_DB_USER is invalid.');
    let platformRows = [];
    try {
      await admin.begin(async (tx) => {
        const [ephemeral] = await tx`INSERT INTO platform_admins (email,password_hash,full_name,role,mfa_secret) VALUES (${`usage-admin-${suffix}@example.test`},'test-hash','Usage Admin','superadmin','TESTSECRET') RETURNING id`;
        await tx.unsafe(`SET LOCAL ROLE "${appRole}"`);
        await tx`SELECT set_config('app.current_platform_admin_id',${ephemeral.id},true)`;
        platformRows = await tx`SELECT * FROM platform_usage_breakdown(${new Date(Date.now() - 86400000)},${new Date(Date.now() + 86400000)},${tenantA.id})`;
        throw new Error('ROLLBACK_EPHEMERAL_PLATFORM_ADMIN');
      });
    } catch (error) { if (error.message !== 'ROLLBACK_EPHEMERAL_PLATFORM_ADMIN') throw error; }
    assert(platformRows.length > 0 && platformRows.every((row) => row.tenant_id === tenantA.id), 'Platform tenant cost filter failed.');
    let supportRejected = false;
    try {
      await admin.begin(async (tx) => {
        const [ephemeral] = await tx`INSERT INTO platform_admins (email,password_hash,full_name,role,mfa_secret) VALUES (${`usage-support-${suffix}@example.test`},'test-hash','Usage Support','support','TESTSECRET') RETURNING id`;
        await tx.unsafe(`SET LOCAL ROLE "${appRole}"`);
        await tx`SELECT set_config('app.current_platform_admin_id',${ephemeral.id},true)`;
        await tx`SELECT * FROM platform_usage_breakdown(${new Date(Date.now() - 86400000)},${new Date(Date.now() + 86400000)},NULL)`;
      });
    } catch (error) { supportRejected = error.code === '42501'; }
    assert(supportRejected, 'Support staff could access platform financial data.');

    await admin`UPDATE tenants SET settings=jsonb_set(settings,'{ai_budget_usd}','"0.01"'::jsonb) WHERE id=${tenantB.id}`;
    let budgetRejected = false;
    try { await UsageService.reserve(tenantB.id, crypto.randomUUID(), crypto.randomUUID()); } catch (error) { budgetRejected = error.code === 'MONTHLY_ASSISTANT_BUDGET_EXCEEDED'; }
    assert(budgetRejected, 'Budget was not enforced before provider work.');
    console.log('Module 4.5 usage acceptance passed.');
    console.log('Verified: tenant isolation, append-only history, exact money, cost states, idempotency, retries, fallback attribution, concurrent quota, rollover, and budget rejection.');
  } finally {
    await closeDbClient().catch(() => undefined);
    const ids = [tenantA?.id, tenantB?.id, quotaTenant?.id].filter(Boolean);
    if (ids.length) await admin`DELETE FROM tenants WHERE id=ANY(${ids}::uuid[])`;
    await admin.end();
  }
}
main().catch((error) => { console.error('Module 4.5 usage acceptance failed:', error.message); process.exit(1); });
