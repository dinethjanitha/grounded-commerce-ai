import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { AppShell } from './app-shell';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));

describe('AppShell', () => {
  it('renders the active navigation and page content', () => {
    render(<AppShell><h1>Workspace content</h1></AppShell>);
    expect(screen.getByRole('heading', { name: 'Workspace content' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Overview' })[0]).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: 'Company' })[0]).toHaveAttribute('href', '/dashboard/company');
  });

  it('opens and closes mobile navigation accessibly', async () => {
    const user = userEvent.setup();
    render(<AppShell><p>Content</p></AppShell>);

    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getByRole('dialog', { name: 'Mobile navigation' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Mobile navigation' })).not.toBeInTheDocument();
  });
});
