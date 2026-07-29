import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { platformLogin, verifyPlatformMfa } from '@/lib/platform/client';
import { PlatformLoginForm } from './platform-login-form';
import { PlatformMfaForm } from './platform-mfa-form';

const push = vi.fn();
const replace = vi.fn();
const refresh = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace, refresh }) }));
vi.mock('@/lib/platform/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/platform/client')>();
  return { ...original, platformLogin: vi.fn(), verifyPlatformMfa: vi.fn() };
});

function renderWithQuery(component: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{component}</QueryClientProvider>);
}

describe('platform authentication forms', () => {
  beforeEach(() => vi.clearAllMocks());

  it('validates administrator credentials and advances only after login succeeds', async () => {
    const user = userEvent.setup();
    renderWithQuery(<PlatformLoginForm />);
    await user.type(screen.getByLabelText('Administrator email'), 'invalid');
    await user.click(screen.getByRole('button', { name: 'Continue with MFA' }));
    expect(await screen.findByText('Enter a valid administrator email address.')).toBeInTheDocument();
    expect(platformLogin).not.toHaveBeenCalled();

    vi.mocked(platformLogin).mockResolvedValue({ mfa_required: true });
    await user.clear(screen.getByLabelText('Administrator email'));
    await user.type(screen.getByLabelText('Administrator email'), 'admin@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-password');
    await user.click(screen.getByRole('button', { name: 'Continue with MFA' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/platform/mfa'));
  });

  it('opens the protected control plane after a valid MFA response', async () => {
    vi.mocked(verifyPlatformMfa).mockResolvedValue({ admin: { id: 'admin-1', email: 'admin@example.com', role: 'superadmin' } });
    const user = userEvent.setup();
    renderWithQuery(<PlatformMfaForm />);
    await user.type(screen.getByLabelText('Authentication code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and open control plane' }));
    await waitFor(() => expect(vi.mocked(verifyPlatformMfa).mock.calls[0]?.[0]).toEqual({ code: '123456' }));
    expect(replace).toHaveBeenCalledWith('/platform');
    expect(refresh).toHaveBeenCalled();
  });
});
