import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import {
  getPlatformSecurityEvents, getPlatformSecurityProfile, getPlatformSessions, revokePlatformSession,
} from '@/lib/platform/client';
import { PlatformSecurityCenter } from './platform-security-center';

vi.mock('@/lib/platform/client', () => ({
  getPlatformSecurityProfile: vi.fn(), getPlatformSessions: vi.fn(), getPlatformSecurityEvents: vi.fn(),
  revokePlatformSession: vi.fn(), changePlatformPassword: vi.fn(), logoutAllPlatformSessions: vi.fn(),
}));

function renderCenter() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><PlatformSecurityCenter /></QueryClientProvider>);
}

describe('PlatformSecurityCenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPlatformSecurityProfile).mockResolvedValue({ password_changed_at: null, failed_login_attempts: 0, locked_until: null, mfa_required: true, mfa_reset_required: false });
    vi.mocked(getPlatformSessions).mockResolvedValue([{ id: 'session-1', is_current: true, created_at: '2026-01-01T00:00:00Z', last_used_at: null, expires_at: '2099-01-01T00:00:00Z', revoked_at: null, ip_address: '127.0.0.1', user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0', device_name: 'Windows browser' }]);
    vi.mocked(getPlatformSecurityEvents).mockResolvedValue([{ id: 'event-1', event_type: 'login.mfa', success: true, ip_address: '127.0.0.1', user_agent: 'Windows Chrome', request_id: null, metadata: {}, created_at: '2026-01-01T00:00:00Z' }]);
    vi.mocked(revokePlatformSession).mockResolvedValue({ current_session_revoked: false });
  });

  it('shows platform protection state and current-device controls', async () => {
    const user = userEvent.setup();
    renderCenter();
    expect(await screen.findByText('Enforced')).toBeInTheDocument();
    expect(screen.getByText('Not locked')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /sessions/i }));
    expect(await screen.findByText('Current')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(vi.mocked(revokePlatformSession).mock.calls[0]?.[0]).toBe('session-1'));
  });

  it('renders authentication activity', async () => {
    const user = userEvent.setup();
    renderCenter();
    await user.click(screen.getByRole('tab', { name: 'Activity' }));
    expect(await screen.findByText('Login / Mfa')).toBeInTheDocument();
  });
});
