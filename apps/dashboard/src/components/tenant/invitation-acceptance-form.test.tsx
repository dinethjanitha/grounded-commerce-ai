import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { acceptTenantInvitation } from '@/lib/tenant/client';
import { InvitationAcceptanceForm } from './invitation-acceptance-form';

vi.mock('@/lib/tenant/client', () => ({ acceptTenantInvitation: vi.fn() }));

function renderForm(token = 'a-secure-invitation-token-with-32-characters') {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><InvitationAcceptanceForm token={token} /></QueryClientProvider>);
}

it('accepts an invitation and presents the sign-in handoff', async () => {
  vi.mocked(acceptTenantInvitation).mockResolvedValue({ id: 'member-1', email: 'member@example.test', full_name: 'New Member', role: 'agent', is_active: true, deactivated_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' });
  const user = userEvent.setup();
  renderForm();
  await user.type(screen.getByLabelText('Full name'), 'New Member');
  await user.type(screen.getByLabelText('Password'), 'Invitation-Password-123');
  await user.type(screen.getByLabelText('Confirm password'), 'Invitation-Password-123');
  await user.click(screen.getByRole('button', { name: /Accept invitation/i }));
  await waitFor(() => expect(vi.mocked(acceptTenantInvitation).mock.calls[0]?.[0]).toBe('a-secure-invitation-token-with-32-characters'));
  expect(await screen.findByRole('heading', { name: 'You are on the team' })).toBeInTheDocument();
});

it('rejects an invitation link without a token', () => {
  renderForm('');
  expect(screen.getByRole('heading', { name: 'Invitation unavailable' })).toBeInTheDocument();
});
