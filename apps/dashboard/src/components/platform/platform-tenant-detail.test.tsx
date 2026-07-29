import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';
import { getPlatformTenant, getPlatformTenantAuditLogs, type PlatformTenantDetail } from '@/lib/platform/client';
import { PlatformTenantDetailWorkspace } from './platform-tenant-detail';

vi.mock('@/lib/platform/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/platform/client')>();
  return { ...original, getPlatformTenant: vi.fn(), getPlatformTenantAuditLogs: vi.fn(), changePlatformTenantPlan: vi.fn(), changePlatformTenantStatus: vi.fn() };
});

const tenant: PlatformTenantDetail = {
  id: '22222222-2222-4222-8222-222222222222', name: 'Suspended Company', domain: 'suspended.test',
  vertical: 'ecommerce', plan_tier: 'pro', status: 'suspended', user_count: 4, active_api_key_count: 0,
  monthly_message_quota: 10_000, settings: { timezone: 'Asia/Colombo', locale: 'en-GB' },
  custom_branding: { primary_color: '#123456' }, suspended_at: '2026-07-01T00:00:00Z',
  suspended_reason: 'Billing review', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-07-01T00:00:00Z',
};

describe('PlatformTenantDetailWorkspace', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getPlatformTenant).mockResolvedValue(tenant); vi.mocked(getPlatformTenantAuditLogs).mockResolvedValue({ audit_logs: [], page: 1, limit: 10, total: 0 }); });

  it('renders tenant identity, usage, settings, and suspension context', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><PlatformTenantDetailWorkspace tenantId={tenant.id} /></QueryClientProvider>);
    expect(await screen.findByRole('heading', { name: 'Suspended Company' })).toBeInTheDocument();
    expect(screen.getByText('Billing review')).toBeInTheDocument();
    expect(screen.getByText('Asia/Colombo')).toBeInTheDocument();
    expect(screen.getByText('en-GB')).toBeInTheDocument();
    expect(screen.getByText('10,000')).toBeInTheDocument();
    expect(screen.getByText('Configured')).toBeInTheDocument();
  });
});
