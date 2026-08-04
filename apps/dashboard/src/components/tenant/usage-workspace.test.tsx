import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { getTenantUsageSummary } from '@/lib/tenant/client';
import { TenantUsageWorkspace } from './usage-workspace';

vi.mock('@/lib/tenant/client', () => ({ getTenantUsageSummary: vi.fn() }));
vi.mock('recharts', () => ({ ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, BarChart: ({ children }: { children: React.ReactNode }) => <div data-testid="usage-chart">{children}</div>, Bar: () => null, CartesianGrid: () => null, Tooltip: () => null, XAxis: () => null, YAxis: () => null }));
function renderUsage() { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return render(<QueryClientProvider client={client}><TenantUsageWorkspace /></QueryClientProvider>); }
const summary = { from: '2026-07-05T00:00:00Z', to: '2026-08-05T00:00:00Z', quota: { quota_limit: 10, quota_used: 10, budget_usd: '1.00', month_cost_usd: '0.25' }, breakdown: [{ day: '2026-08-04', operation_type: 'assistant_response', provider: 'openrouter', model: 'model-a', status: 'fallback', request_count: 2, failure_count: 1, fallback_count: 1, prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, provider_cost_usd: '0.25', average_latency_ms: '12', actual_cost_count: 1, estimated_cost_count: 1, unavailable_cost_count: 0 }] };

describe('TenantUsageWorkspace', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getTenantUsageSummary).mockResolvedValue(summary); });
  it('renders quota, cost, filters, chart, failures, fallback, and quota-exceeded state', async () => { const user = userEvent.setup(); renderUsage(); expect(await screen.findByText('10/10')).toBeInTheDocument(); expect(screen.getAllByText('$0.2500')).toHaveLength(2); expect(screen.getByTestId('usage-chart')).toBeInTheDocument(); expect(screen.getByRole('alert')).toHaveTextContent('quota exceeded'); await user.click(screen.getByRole('button', { name: '7d' })); await waitFor(() => expect(getTenantUsageSummary).toHaveBeenCalledTimes(2)); });
  it('renders an empty state', async () => { vi.mocked(getTenantUsageSummary).mockResolvedValue({ ...summary, quota: { ...summary.quota, quota_used: 0, month_cost_usd: '0' }, breakdown: [] }); renderUsage(); expect(await screen.findByText('No usage in this range')).toBeInTheDocument(); });
  it('renders an error and retries', async () => { vi.mocked(getTenantUsageSummary).mockRejectedValue(new Error('offline')); const user = userEvent.setup(); renderUsage(); expect(await screen.findByText('Usage data could not be loaded')).toBeInTheDocument(); await user.click(screen.getByRole('button', { name: 'Retry' })); expect(getTenantUsageSummary).toHaveBeenCalledTimes(2); });
});
