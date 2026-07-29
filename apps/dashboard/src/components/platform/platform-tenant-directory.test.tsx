import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { getPlatformTenants, type PlatformTenantSummary } from '@/lib/platform/client';
import { PlatformTenantDirectory } from './platform-tenant-directory';

vi.mock('@/lib/platform/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/platform/client')>();
  return { ...original, getPlatformTenants: vi.fn() };
});

const tenant: PlatformTenantSummary = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Example Company', domain: 'example.test',
  vertical: 'services', plan_tier: 'starter', status: 'active', user_count: 3,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
};

function renderDirectory() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><PlatformTenantDirectory /></QueryClientProvider>);
}

describe('PlatformTenantDirectory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPlatformTenants).mockResolvedValue({ tenants: [tenant], page: 1, limit: 20, total: 1 });
  });

  it('renders operational tenant data and links to details', async () => {
    renderDirectory();
    expect(await screen.findByText('Example Company')).toBeInTheDocument();
    expect(screen.getByText('example.test')).toBeInTheDocument();
    expect(screen.getByText(/^active$/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Example Company' })).toHaveAttribute('href', `/platform/tenants/${tenant.id}`);
  });

  it('submits a trimmed search and resets to the first page', async () => {
    const user = userEvent.setup();
    renderDirectory();
    await screen.findByText('Example Company');
    await user.type(screen.getByLabelText('Search tenants'), '  example.test  ');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(vi.mocked(getPlatformTenants).mock.calls.some(([page, search]) => page === 1 && search === 'example.test')).toBe(true));
  });
});
