import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { getSecurityEvents, getSecurityProfile, getSessions, revokeSession } from '@/lib/account/client';
import { SecurityCenter } from './security-center';

vi.mock('@/lib/account/client', () => ({
  getSecurityProfile: vi.fn(), getSessions: vi.fn(), getSecurityEvents: vi.fn(), revokeSession: vi.fn(),
  changePassword: vi.fn(), setupMfa: vi.fn(), confirmMfa: vi.fn(), disableMfa: vi.fn(), logoutAllSessions: vi.fn(),
}));

function renderCenter() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><SecurityCenter /></QueryClientProvider>);
}

describe('SecurityCenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSecurityProfile).mockResolvedValue({ email_verified: true, email_verified_at: '2026-01-01T00:00:00Z', mfa_enabled: false, password_changed_at: null, failed_login_attempts: 0, locked_until: null });
    vi.mocked(getSessions).mockResolvedValue([{ id: 'session-1', is_current: false, created_at: '2026-01-01T00:00:00Z', last_used_at: null, expires_at: '2099-01-01T00:00:00Z', revoked_at: null, ip_address: '127.0.0.1', user_agent: 'Windows Chrome', device_name: null }]);
    vi.mocked(getSecurityEvents).mockResolvedValue([]);
    vi.mocked(revokeSession).mockResolvedValue({ current_session_revoked: false });
  });

  it('renders trusted profile state and allows session revocation', async () => {
    const user = userEvent.setup();
    renderCenter();
    expect(await screen.findByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('Not enabled')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /sessions/i }));
    await user.click(await screen.findByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(vi.mocked(revokeSession).mock.calls[0]?.[0]).toBe('session-1'));
  });

  it('labels the current device with a sign-out action', async () => {
    vi.mocked(getSessions).mockResolvedValue([{ id: 'session-current', is_current: true, created_at: '2026-01-01T00:00:00Z', last_used_at: null, expires_at: '2099-01-01T00:00:00Z', revoked_at: null, ip_address: '127.0.0.1', user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0', device_name: 'Chrome on Windows' }]);
    const user = userEvent.setup();
    renderCenter();

    await user.click(await screen.findByRole('tab', { name: /sessions/i }));
    expect(await screen.findByText('Chrome on Windows')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});
