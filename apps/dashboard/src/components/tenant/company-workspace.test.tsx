import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { getTenantEntitlements, getTenantProfile, updateTenantProfile, type TenantProfile } from '@/lib/tenant/client';
import { CompanyWorkspace } from './company-workspace';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/tenant/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/tenant/client')>();
  return { ...original, getTenantProfile: vi.fn(), getTenantEntitlements: vi.fn(), updateTenantProfile: vi.fn() };
});

const tenant: TenantProfile = {
  id: 'tenant-1', name: 'Example Company', domain: 'example.com', vertical: 'services', plan_tier: 'starter',
  monthly_message_quota: 1000, custom_branding: {}, settings: { timezone: 'Asia/Colombo', locale: 'en-GB', preserved: true },
  status: 'active', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
};

function renderWorkspace(canManage: boolean) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><CompanyWorkspace canManage={canManage} /></QueryClientProvider>);
}

describe('CompanyWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTenantProfile).mockResolvedValue(tenant);
    vi.mocked(getTenantEntitlements).mockResolvedValue({
      plan_tier: 'starter', max_users: 5, max_api_keys: 2, max_documents: 100, storage_bytes: 1_073_741_824,
      requests_per_minute: 60, monthly_messages: 1000, features: { web_widget: true, custom_branding: false },
      current_users: 1, current_api_keys: 0, current_documents: 3, current_storage_bytes: 1024,
    });
    vi.mocked(updateTenantProfile).mockImplementation(async (_current, values) => ({ ...tenant, ...values, settings: { ...tenant.settings, timezone: values.timezone, locale: values.locale } }));
  });

  it('loads company data and submits owner changes', async () => {
    const user = userEvent.setup();
    renderWorkspace(true);
    const name = await screen.findByLabelText('Company name');
    expect(name).toHaveValue('Example Company');
    expect(screen.getByText('Web Widget')).toBeInTheDocument();

    await user.clear(name);
    await user.type(name, 'Updated Company');
    await user.selectOptions(screen.getByLabelText('Industry'), 'ecommerce');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateTenantProfile).toHaveBeenCalledWith(tenant, expect.objectContaining({ name: 'Updated Company', vertical: 'ecommerce' })));
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps company settings read-only for non-admin roles', async () => {
    renderWorkspace(false);
    expect(await screen.findByLabelText('Company name')).toBeDisabled();
    expect(screen.getByText(/Only company owners and administrators/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });
});
