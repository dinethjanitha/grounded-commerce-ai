import { withTenantContext } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import type { GenerationOperationalMetadata, ProviderAttempt } from '../generation/generation.types.js';
import { decimalSumExceeds, estimateCost, findPricing, maximumConfiguredReservation, normalizeProviderCost } from './pricing.js';

export class UsageMeteringError extends Error {
  constructor(public readonly code: string, public readonly statusCode: number) {
    super(code);
    this.name = 'UsageMeteringError';
  }
}

function monthStart(now = new Date()) { return `${now.toISOString().slice(0, 7)}-01`; }
function numericSetting(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  return /^\d+(?:\.\d{1,12})?$/.test(text) && BigInt(text.replace('.', '')) > 0n ? text : null;
}

export interface UsageReservation { ledgerId: string; operationId: string; quotaLimit: number; quotaUsed: number; budgetUsd: string | null }

export class UsageService {
  static async reserveOrResume(tenantId: string, operationId: string, correlationRequestId: string): Promise<UsageReservation> {
    const existing = await withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`SELECT id, operation_id, status FROM usage_request_ledger WHERE operation_id=${operationId}`;
      return row;
    });
    if (!existing) return this.reserve(tenantId, operationId, correlationRequestId);
    if (existing.status !== 'reserved') throw new UsageMeteringError('OPERATION_ALREADY_FINALIZED', 409);
    return { ledgerId: existing.id, operationId: existing.operation_id, quotaLimit: 0, quotaUsed: 0, budgetUsd: null };
  }

  static async reserve(tenantId: string, operationId: string, correlationRequestId: string): Promise<UsageReservation> {
    return withTenantContext(tenantId, async (sql: any) => {
      const [tenant] = await sql`
        SELECT t.monthly_message_quota, t.settings, p.monthly_messages, t.status AS tenant_status,
          s.status AS subscription_status, s.trial_ends_at
        FROM tenants t LEFT JOIN LATERAL (SELECT plan_tier, status, trial_ends_at FROM tenant_subscriptions WHERE tenant_id=t.id ORDER BY created_at DESC LIMIT 1) s ON TRUE
        JOIN plan_entitlements p ON p.plan_tier=COALESCE(s.plan_tier,t.plan_tier)
        WHERE t.id = ${tenantId} FOR UPDATE OF t
      `;
      if (!tenant) throw new UsageMeteringError('TENANT_NOT_AVAILABLE', 403);
      if (tenant.tenant_status !== 'active') throw new UsageMeteringError('TENANT_SUSPENDED', 403);
      if (tenant.subscription_status === 'trialing' && tenant.trial_ends_at && new Date(tenant.trial_ends_at).getTime() <= Date.now()) throw new UsageMeteringError('TRIAL_EXPIRED', 402);
      if (tenant.subscription_status === 'expired' || tenant.subscription_status === 'canceled') throw new UsageMeteringError('SUBSCRIPTION_INACTIVE', 402);
      const existing = await sql`SELECT id, status FROM usage_request_ledger WHERE operation_id = ${operationId}`;
      if (existing.length) throw new UsageMeteringError('DUPLICATE_OPERATION', 409);

      const quotaLimit = Math.min(Number(tenant.monthly_message_quota), Number(tenant.monthly_messages));
      const [{ used }] = await sql`
        SELECT COUNT(*)::INTEGER AS used FROM usage_request_ledger
        WHERE quota_month = ${monthStart()}::DATE AND quota_consumed
      `;
      if (Number(used) >= quotaLimit) throw new UsageMeteringError('MONTHLY_ASSISTANT_QUOTA_EXCEEDED', 429);

      const settings = (tenant.settings || {}) as Record<string, unknown>;
      const budgetUsd = numericSetting(settings.ai_budget_usd);
      let reservation = '0.000000000000';
      if (budgetUsd) {
        const configuredReservation = env.GENERATION_PROVIDER === 'openrouter'
          ? maximumConfiguredReservation([env.OPENROUTER_PRIMARY_MODEL, env.OPENROUTER_COMPLEX_MODEL, env.OPENROUTER_FALLBACK_MODEL])
          : '0.000000000000';
        if (configuredReservation === null) throw new UsageMeteringError('BUDGET_PRICING_UNAVAILABLE', 409);
        reservation = configuredReservation;
        const [totals] = await sql`
          SELECT COALESCE((SELECT SUM(provider_cost_usd) FROM usage_logs
              WHERE created_at >= ${monthStart()}::DATE), 0) AS spent,
            COALESCE((SELECT SUM(budget_reservation_usd) FROM usage_request_ledger
              WHERE quota_month = ${monthStart()}::DATE AND status = 'reserved'), 0) AS reserved
        `;
        if (decimalSumExceeds([String(totals.spent), String(totals.reserved), reservation], budgetUsd)) {
          throw new UsageMeteringError('MONTHLY_ASSISTANT_BUDGET_EXCEEDED', 402);
        }
      }
      const [ledger] = await sql`
        INSERT INTO usage_request_ledger
          (tenant_id, operation_id, correlation_request_id, operation_type, quota_month, budget_reservation_usd)
        VALUES (${tenantId}, ${operationId}, ${correlationRequestId.slice(0, 100) || null},
          'assistant_response', ${monthStart()}::DATE, ${reservation})
        RETURNING id
      `;
      return { ledgerId: ledger.id, operationId, quotaLimit, quotaUsed: Number(used) + 1, budgetUsd };
    });
  }

  static async complete(tenantId: string, reservation: UsageReservation, metadata: GenerationOperationalMetadata, attempts: ProviderAttempt[]) {
    await withTenantContext(tenantId, async (sql: any) => {
      const rows = attempts.length ? attempts : [{
        attemptNumber: 1, provider: metadata.provider, model: metadata.model, providerRequestId: metadata.provider_request_id,
        status: metadata.status, failureCode: metadata.reason, promptTokens: metadata.prompt_tokens,
        completionTokens: metadata.completion_tokens, totalTokens: metadata.total_tokens,
        providerCost: null, latencyMs: metadata.generation_latency_ms, fallbackModelUsed: metadata.fallback_model_used,
      } satisfies ProviderAttempt];
      for (const attempt of rows) {
        if (attempt.providerRequestId) {
          const duplicate = await sql`
            SELECT request_ledger_id FROM usage_logs
            WHERE provider=${attempt.provider} AND provider_request_id=${attempt.providerRequestId}
          `;
          if (duplicate.length && duplicate[0].request_ledger_id !== reservation.ledgerId) continue;
        }
        const pricing = findPricing(attempt.provider, attempt.model);
        const actual = attempt.providerCost ? normalizeProviderCost(attempt.providerCost) : null;
        const hasUsage = attempt.promptTokens !== null && attempt.completionTokens !== null && attempt.totalTokens !== null;
        const notApplicable = attempt.provider === 'deterministic' || attempt.provider === 'none';
        const costStatus = actual !== null ? 'actual' : notApplicable ? 'not_applicable' : pricing && hasUsage ? 'estimated' : 'unavailable';
        const cost = actual ?? (notApplicable ? '0.000000000000' : pricing && hasUsage
          ? estimateCost(pricing, attempt.promptTokens!, attempt.completionTokens!) : null);
        await sql`
          INSERT INTO usage_logs
            (tenant_id, request_ledger_id, attempt_number, operation_type, provider, model,
             provider_request_id, route, status, failure_code, fallback_model_used, latency_ms,
             prompt_tokens, completion_tokens, total_tokens, provider_cost_usd,
             cost_calculation_status, pricing_version, pricing_currency, pricing_effective_date,
             input_rate_per_million, output_rate_per_million)
          VALUES (${tenantId}, ${reservation.ledgerId}, ${attempt.attemptNumber}, 'assistant_response',
            ${attempt.provider}, ${attempt.model}, ${attempt.providerRequestId}, ${metadata.route},
            ${attempt.status}, ${attempt.failureCode}, ${attempt.fallbackModelUsed}, ${attempt.latencyMs},
            ${attempt.promptTokens}, ${attempt.completionTokens}, ${attempt.totalTokens}, ${cost},
            ${costStatus}, ${pricing?.version || null}, ${costStatus === 'unavailable' ? null : 'USD'},
            ${pricing?.effectiveDate || null}, ${pricing?.inputRatePerMillion || null}, ${pricing?.outputRatePerMillion || null})
          ON CONFLICT (tenant_id, request_ledger_id, attempt_number)
            WHERE request_ledger_id IS NOT NULL DO NOTHING
        `;
      }
      await sql`
        UPDATE usage_request_ledger SET status = ${metadata.status === 'provider_error' ? 'failed' : 'completed'},
          budget_reservation_usd = 0, error_code = ${metadata.reason}, completed_at = CURRENT_TIMESTAMP
        WHERE id = ${reservation.ledgerId} AND status = 'reserved'
      `;
    });
  }

  static async fail(tenantId: string, reservation: UsageReservation, code: string) {
    const metadata: GenerationOperationalMetadata = { status: 'provider_error', provider: 'none', model: null, route: null,
      routing_reason: 'request_failed_before_generation', provider_request_id: null, prompt_tokens: 0,
      completion_tokens: 0, total_tokens: 0, generation_latency_ms: 0, end_to_end_latency_ms: 0,
      attempts: 0, fallback_model_used: false, reason: code };
    await this.complete(tenantId, reservation, metadata, []);
  }

  static async tenantSummary(tenantId: string, from: Date, to: Date) {
    return withTenantContext(tenantId, async (sql: any) => {
      const rows = await sql`
        SELECT (created_at AT TIME ZONE 'UTC')::DATE AS day, operation_type, provider, model, status,
          COUNT(DISTINCT request_ledger_id)::INTEGER AS request_count,
          COUNT(DISTINCT request_ledger_id) FILTER (WHERE status IN ('provider_error','invalid_output'))::INTEGER AS failure_count,
          COUNT(DISTINCT request_ledger_id) FILTER (WHERE fallback_model_used OR status='fallback')::INTEGER AS fallback_count,
          COALESCE(SUM(prompt_tokens),0)::BIGINT AS prompt_tokens,
          COALESCE(SUM(completion_tokens),0)::BIGINT AS completion_tokens,
          COALESCE(SUM(total_tokens),0)::BIGINT AS total_tokens,
          COALESCE(SUM(provider_cost_usd),0)::NUMERIC(20,12) AS provider_cost_usd,
          COALESCE(AVG(latency_ms),0)::NUMERIC(20,2) AS average_latency_ms,
          COUNT(*) FILTER (WHERE cost_calculation_status='actual')::INTEGER AS actual_cost_count,
          COUNT(*) FILTER (WHERE cost_calculation_status='estimated')::INTEGER AS estimated_cost_count,
          COUNT(*) FILTER (WHERE cost_calculation_status='unavailable')::INTEGER AS unavailable_cost_count
        FROM usage_logs WHERE created_at >= ${from} AND created_at < ${to}
        GROUP BY day, operation_type, provider, model, status ORDER BY day, provider, model
      `;
      const [quota] = await sql`
        SELECT LEAST(t.monthly_message_quota,p.monthly_messages)::INTEGER AS quota_limit,
          (SELECT COUNT(*)::INTEGER FROM usage_request_ledger WHERE quota_month=${monthStart()}::DATE AND quota_consumed) AS quota_used,
          NULLIF(t.settings->>'ai_budget_usd','') AS budget_usd,
          COALESCE((SELECT SUM(provider_cost_usd) FROM usage_logs WHERE created_at >= ${monthStart()}::DATE),0)::NUMERIC(20,12) AS month_cost_usd
        FROM tenants t JOIN plan_entitlements p ON p.plan_tier=t.plan_tier WHERE t.id=${tenantId}
      `;
      return { from: from.toISOString(), to: to.toISOString(), quota, breakdown: rows };
    });
  }
}
