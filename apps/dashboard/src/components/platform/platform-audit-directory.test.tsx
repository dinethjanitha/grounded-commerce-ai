import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { getPlatformAuditLogs, getPlatformTenants } from '@/lib/platform/client';
import { PlatformAuditDirectory } from './platform-audit-directory';

vi.mock('@/lib/platform/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/platform/client')>();
  return { ...original, getPlatformAuditLogs: vi.fn(), getPlatformTenants: vi.fn() };
});

describe('PlatformAuditDirectory', () => {
  it('renders resolved audit context and reveals state changes', async () => {
    vi.mocked(getPlatformTenants).mockResolvedValue({ tenants: [], page: 1, limit: 20, total: 0 });
    vi.mocked(getPlatformAuditLogs).mockResolvedValue({ page: 1, limit: 20, total: 1, audit_logs: [{
      id: '00000000-0000-4000-8000-000000000001', tenant_id: '00000000-0000-4000-8000-000000000002',
      tenant_name: 'Acme Support', tenant_domain: 'acme.example.test', actor_type: 'platform_admin',
      actor_id: '00000000-0000-4000-8000-000000000003', actor_email: 'admin@example.test',
      action: 'tenant.suspended', target_type: 'tenant', target_id: '00000000-0000-4000-8000-000000000002',
      previous_state: { status: 'active' }, new_state: { status: 'suspended' }, ip_address: '127.0.0.1',
      request_id: 'audit-test', reason: 'Security review', created_at: '2026-07-29T10:00:00.000Z',
    }] });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><PlatformAuditDirectory /></QueryClientProvider>);

    expect(await screen.findByText('Tenant Suspended')).toBeInTheDocument();
    expect(screen.getByText('Acme Support')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Inspect tenant.suspended' }));
    expect(screen.getByText(/"status": "active"/)).toBeInTheDocument();
    expect(screen.getByText(/"status": "suspended"/)).toBeInTheDocument();
  });
});
