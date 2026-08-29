export interface ModelPricing {
  provider: string;
  model: string;
  version: string;
  currency: 'USD';
  effectiveDate: string;
  inputRatePerMillion: string;
  outputRatePerMillion: string;
}

// Versioned snapshots based on the provider catalog checked for Module 4.4.
// Rates are USD per one million tokens and are copied into each estimated row.
export const MODEL_PRICING: readonly ModelPricing[] = [
  { provider: 'openrouter', model: 'google/gemini-2.5-flash', version: 'openrouter-2026-08-04-v1', currency: 'USD', effectiveDate: '2026-08-04', inputRatePerMillion: '0.150000000000', outputRatePerMillion: '0.600000000000' },
  { provider: 'openrouter', model: 'google/gemini-2.5-flash-lite', version: 'openrouter-2026-08-04-v1', currency: 'USD', effectiveDate: '2026-08-04', inputRatePerMillion: '0.100000000000', outputRatePerMillion: '0.400000000000' },
  { provider: 'openrouter', model: 'google/gemini-2.5-pro', version: 'openrouter-2026-08-04-v1', currency: 'USD', effectiveDate: '2026-08-04', inputRatePerMillion: '1.250000000000', outputRatePerMillion: '10.000000000000' },
  { provider: 'openrouter', model: 'openai/gpt-oss-20b', version: 'openrouter-2026-08-04-v1', currency: 'USD', effectiveDate: '2026-08-04', inputRatePerMillion: '0.030000000000', outputRatePerMillion: '0.140000000000' },
  { provider: 'openrouter', model: 'anthropic/claude-3.5-haiku', version: 'openrouter-2026-08-04-v1', currency: 'USD', effectiveDate: '2026-08-04', inputRatePerMillion: '0.800000000000', outputRatePerMillion: '4.000000000000' },
] as const;

const SCALE = 1_000_000_000_000n;
function scaled(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * SCALE + BigInt((fraction + '000000000000').slice(0, 12));
}
function decimal(value: bigint) {
  return `${value / SCALE}.${(value % SCALE).toString().padStart(12, '0')}`;
}

export function findPricing(provider: string, model: string | null) {
  return model ? MODEL_PRICING.find((entry) => entry.provider === provider && entry.model === model) || null : null;
}

export function estimateCost(pricing: ModelPricing, promptTokens: number, completionTokens: number) {
  const numerator = BigInt(promptTokens) * scaled(pricing.inputRatePerMillion)
    + BigInt(completionTokens) * scaled(pricing.outputRatePerMillion);
  return decimal((numerator + 500_000n) / 1_000_000n);
}

export function normalizeProviderCost(value: string) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const kept = (fraction + '0000000000000').slice(0, 13);
  let result = BigInt(whole) * SCALE + BigInt(kept.slice(0, 12));
  if (Number(kept[12]) >= 5) result += 1n;
  return decimal(result);
}

export function maximumConfiguredReservation(models: string[]) {
  const pricing = models.map((model) => findPricing('openrouter', model));
  if (pricing.some((entry) => !entry)) return null;
  // Grounded contracts allow at most 150k evidence characters. A conservative
  // 40k-token input plus the configured 1,200-token output prevents concurrent
  // requests from collectively stepping past a tenant budget.
  return pricing.reduce((maximum, entry) => {
    const value = estimateCost(entry!, 40_000, 1_200);
    return scaled(value) > scaled(maximum) ? value : maximum;
  }, '0.000000000000');
}

export function decimalSumExceeds(values: string[], limit: string) {
  return values.reduce((sum, value) => sum + scaled(value), 0n) > scaled(limit);
}
