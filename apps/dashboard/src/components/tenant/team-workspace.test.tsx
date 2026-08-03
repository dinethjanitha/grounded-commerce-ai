import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { createTenantInvitation, getTenantInvitations, getTenantMembers, resendTenantInvitation, type TenantInvitation, type TenantMember } from '@/lib/tenant/client';
import { TeamWorkspace } from './team-workspace';

vi.mock('@/lib/tenant/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/tenant/client')>();
  return { ...original, getTenantMembers: vi.fn(), getTenantInvitations: vi.fn(), createTenantInvitation: vi.fn(), updateTenantMember: vi.fn(), deactivateTenantMember: vi.fn(), transferTenantOwnership: vi.fn(), resendTenantInvitation: vi.fn(), revokeTenantInvitation: vi.fn() };
});

const members: TenantMember[] = [
  { id: 'owner-1', email: 'owner@example.test', full_name: 'Company Owner', role: 'owner', is_active: true, deactivated_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  { id: 'agent-1', email: 'agent@example.test', full_name: 'Support Agent', role: 'agent', is_active: true, deactivated_at: null, created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' },
];
const invitations: TenantInvitation[] = [{ id: 'inv-1', email: 'new@example.test', role: 'agent', status: 'pending', invited_by: 'owner-1', expires_at: '2099-01-01T00:00:00Z', accepted_at: null, revoked_at: null, created_at: '2026-01-03T00:00:00Z', updated_at: '2026-01-03T00:00:00Z' }];

function renderWorkspace(currentRole: 'owner' | 'admin' = 'owner') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><TeamWorkspace currentUserId="owner-1" currentRole={currentRole} /></QueryClientProvider>);
}

describe('TeamWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTenantMembers).mockResolvedValue({ members, page: 1, limit: 20, total: 2 });
    vi.mocked(getTenantInvitations).mockResolvedValue(invitations);
    vi.mocked(createTenantInvitation).mockResolvedValue(invitations[0]!);
    vi.mocked(resendTenantInvitation).mockResolvedValue(invitations[0]!);
  });

  it('shows member roles and creates an invitation', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    expect(await screen.findByText('Support Agent')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Role for Support Agent' })).toHaveValue('agent');

    await user.click(screen.getByRole('button', { name: 'Invite member' }));
    await user.type(screen.getByLabelText('Email address'), 'new-user@example.test');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(vi.mocked(createTenantInvitation).mock.calls[0]?.[0]).toEqual({ email: 'new-user@example.test', role: 'agent', expires_in_hours: 72 }));
  });

  it('does not offer administrator invitations to admins', async () => {
    const user = userEvent.setup();
    renderWorkspace('admin');
    await user.click(await screen.findByRole('button', { name: 'Invite member' }));
    expect(screen.queryByRole('option', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('allows an expired invitation to be resent', async () => {
    const user = userEvent.setup();
    const expiredInvitation: TenantInvitation = { ...invitations[0]!, id: 'expired-invitation', email: 'expired@example.test', status: 'expired', expires_at: '2025-01-01T00:00:00Z' };
    vi.mocked(getTenantInvitations).mockResolvedValue([expiredInvitation]);
    vi.mocked(resendTenantInvitation).mockResolvedValue({ ...expiredInvitation, status: 'pending', expires_at: '2099-01-01T00:00:00Z' });
    renderWorkspace();

    await user.click(await screen.findByRole('tab', { name: 'Invitations' }));
    await user.click(await screen.findByRole('button', { name: 'Resend invitation to expired@example.test' }));

    await waitFor(() => expect(vi.mocked(resendTenantInvitation).mock.calls[0]?.[0]).toBe('expired-invitation'));
  });
});
