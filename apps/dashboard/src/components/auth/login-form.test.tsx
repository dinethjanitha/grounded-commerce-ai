import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { login } from '@/lib/auth/client';
import { LoginForm } from './login-form';

const replace = vi.fn();
const refresh = vi.fn();
const push = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh, push }) }));
vi.mock('@/lib/auth/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/auth/client')>();
  return { ...original, login: vi.fn(), loginWithGoogle: vi.fn() };
});

function renderForm() {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><LoginForm /></QueryClientProvider>);
}

describe('LoginForm', () => {
  it('shows local validation errors before calling the API', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText('Work email'), 'invalid');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(await screen.findByText('Enter a valid work email address.')).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });

  it('navigates to MFA when the backend requests a challenge', async () => {
    vi.mocked(login).mockResolvedValue({ mfa_required: true });
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText('Work email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-password');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/mfa'));
  });
});
