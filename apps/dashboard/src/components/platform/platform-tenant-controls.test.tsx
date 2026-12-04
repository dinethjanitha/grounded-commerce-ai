import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import {
  changePlatformTenantPlan,
  changePlatformTenantStatus,
  getPlatformPlans,
  getPlatformTenantTrial,
  type PlatformTenantDetail,
} from '@/lib/platform/client';
import { PlatformTenantControls } from './platform-tenant-controls';

vi.mock('@/lib/platform/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/platform/client')>();
  return {
    ...original,
    changePlatformTenantPlan: vi.fn(),
    changePlatformTenantStatus: vi.fn(),
    getPlatformPlans: vi.fn(),
    getPlatformTenantTrial: vi.fn(),
  };
});

const tenant: PlatformTenantDetail = {
  id: '33333333-3333-4333-8333-333333333333', name: 'Managed Company', domain: 'managed.test',
  vertical: 'services', plan_tier: 'starter', status: 'active', user_count: 2, active_api_key_count: 1,
  monthly_message_quota: 1000, settings: {}, custom_branding: {}, suspended_at: null, suspended_reason: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
};

function renderControls(value: PlatformTenantDetail = tenant) {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><PlatformTenantControls tenant={value} /></QueryClientProvider>);
}

describe('PlatformTenantControls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(changePlatformTenantPlan).mockResolvedValue({ id: tenant.id, plan_tier: 'pro', auth_version: 2 });
    vi.mocked(changePlatformTenantStatus).mockResolvedValue({ id: tenant.id, status: 'suspended', auth_version: 2 });
    vi.mocked(getPlatformTenantTrial).mockResolvedValue(null);
    vi.mocked(getPlatformPlans).mockResolvedValue([
      {
        plan_tier: 'starter', display_name: 'Starter', description: 'Starter tier', status: 'active',
        trial_days: 14, features: {}, display_order: 1, max_users: 5, max_api_keys: 2, max_documents: 50,
        storage_bytes: 104857600, requests_per_minute: 60, monthly_messages: 1000, currency: 'USD',
        monthly_price: '29.00', annual_price: '290.00', effective_from: null,
      },
      {
        plan_tier: 'enterprise', display_name: 'Enterprise', description: 'Enterprise tier', status: 'active',
        trial_days: 14, features: {}, display_order: 2, max_users: 50, max_api_keys: 20, max_documents: 5000,
        storage_bytes: 10737418240, requests_per_minute: 600, monthly_messages: 100000, currency: 'USD',
        monthly_price: '299.00', annual_price: '2990.00', effective_from: null,
      },
    ]);
  });

  it('requires a reason and submits a different subscription plan', async () => {
    const user = userEvent.setup();
    renderControls();
    await user.click(screen.getByRole('button', { name: 'Change plan' }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByRole('option', { name: /Enterprise/i });
    await user.click(within(dialog).getByRole('button', { name: 'Change plan' }));
    expect(await within(dialog).findByText(/Provide an administrative reason/)).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('New plan'), 'enterprise');
    await user.type(within(dialog).getByLabelText('Administrative reason'), 'Approved enterprise expansion');
    await user.click(within(dialog).getByRole('button', { name: 'Change plan' }));
    await waitFor(() => expect(vi.mocked(changePlatformTenantPlan).mock.calls[0]?.slice(0, 2)).toEqual([tenant.id, { plan_tier: 'enterprise', reason: 'Approved enterprise expansion' }]));
  });

  it('submits suspension only after explicit confirmation dialog input', async () => {
    const user = userEvent.setup();
    renderControls();
    await user.click(screen.getByRole('button', { name: 'Suspend' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Administrative reason'), 'Security incident review');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend tenant' }));
    await waitFor(() => expect(vi.mocked(changePlatformTenantStatus).mock.calls[0]?.slice(0, 3)).toEqual([tenant.id, 'suspended', { reason: 'Security incident review' }]));
  });

  it('requires the exact domain before permanent closure', async () => {
    const user = userEvent.setup();
    renderControls();
    await user.click(screen.getByRole('button', { name: 'Close tenant' }));
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close permanently' });
    expect(close).toBeDisabled();
    await user.type(within(dialog).getByLabelText(`Type ${tenant.domain} to confirm`), 'wrong.test');
    expect(close).toBeDisabled();
    await user.clear(within(dialog).getByLabelText(`Type ${tenant.domain} to confirm`));
    await user.type(within(dialog).getByLabelText(`Type ${tenant.domain} to confirm`), tenant.domain);
    expect(close).toBeEnabled();
  });
});
