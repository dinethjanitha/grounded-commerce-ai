import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { AppShell } from './app-shell';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('@/lib/tenant/realtime-client', () => ({ getNotifications: async () => ({ items: [], unread_count: 0, next_cursor: null }), updateNotification: vi.fn(), useInboxRealtime: () => ({ status: 'connected', polling: false }) }));
vi.mock('@/lib/tenant/client', () => ({ heartbeatMyAgent: vi.fn() }));
const renderShell=(children:React.ReactNode)=>render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><AppShell>{children}</AppShell></QueryClientProvider>);

describe('AppShell', () => {
  it('renders the active navigation and page content', () => {
    renderShell(<h1>Workspace content</h1>);
    expect(screen.getByRole('heading', { name: 'Workspace content' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Overview' })[0]).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: 'Company' })[0]).toHaveAttribute('href', '/dashboard/company');
  });

  it('opens and closes mobile navigation accessibly', async () => {
    const user = userEvent.setup();
    renderShell(<p>Content</p>);

    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getByRole('dialog', { name: 'Mobile navigation' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Mobile navigation' })).not.toBeInTheDocument();
  });
});
