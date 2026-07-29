import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { createTenantApiKey, getTenantApiKeys, revokeTenantApiKey, type CreatedTenantApiKey, type TenantApiKey } from '@/lib/tenant/client';
import { ApiKeyWorkspace } from './api-key-workspace';

vi.mock('@/lib/tenant/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/tenant/client')>();
  return { ...original, getTenantApiKeys: vi.fn(), createTenantApiKey: vi.fn(), revokeTenantApiKey: vi.fn() };
});

const existingKey: TenantApiKey = {
  id: 'key-1', key_prefix: 'tpk_live_abcd1234', name: 'Existing integration',
  permissions: ['config:read'], is_active: true, expires_at: '2099-01-01T00:00:00Z',
  last_used_at: null, revoked_at: null, created_at: '2026-01-01T00:00:00Z',
};

const createdKey: CreatedTenantApiKey = {
  id: 'key-2', key_prefix: 'tpk_live_efgh5678', name: 'Production chatbot',
  permissions: ['chat:write', 'config:read'], expires_at: '2099-04-01T00:00:00Z',
  created_at: '2026-01-02T00:00:00Z', api_key: 'tpk_live_efgh5678_one-time-secret',
};

function renderWorkspace() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><ApiKeyWorkspace /></QueryClientProvider>);
}

describe('ApiKeyWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTenantApiKeys).mockResolvedValue([existingKey]);
    vi.mocked(createTenantApiKey).mockResolvedValue(createdKey);
    vi.mocked(revokeTenantApiKey).mockResolvedValue(undefined);
  });

  it('shows only stored key metadata and protects the newly created secret', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    expect(await screen.findByText('Existing integration')).toBeInTheDocument();
    expect(screen.getByText('tpk_live_abcd1234_********')).toBeInTheDocument();
    expect(screen.queryByText(createdKey.api_key)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create key' }));
    await user.type(screen.getByLabelText('Key name'), 'Production chatbot');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create key' }));

    await waitFor(() => expect(vi.mocked(createTenantApiKey).mock.calls[0]?.[0]).toEqual({
      name: 'Production chatbot', permissions: ['chat:write', 'config:read'], expires_in_days: 90,
    }));
    expect(await screen.findByText(createdKey.api_key)).toBeInTheDocument();

    const done = screen.getByRole('button', { name: 'Done' });
    expect(done).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'I stored this key in a secure secrets manager.' }));
    expect(done).toBeEnabled();
    await user.click(done);
    expect(screen.queryByText(createdKey.api_key)).not.toBeInTheDocument();
  });

  it('requires confirmation before revoking an active key', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(await screen.findByRole('button', { name: 'Revoke Existing integration' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Revoke API key?')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Revoke key' }));
    await waitFor(() => expect(vi.mocked(revokeTenantApiKey).mock.calls[0]?.[0]).toBe('key-1'));
  });
});
