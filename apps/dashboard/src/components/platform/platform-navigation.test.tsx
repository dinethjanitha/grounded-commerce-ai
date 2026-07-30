import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { PlatformNavigation } from './platform-navigation';

vi.mock('next/navigation', () => ({ usePathname: () => '/platform' }));

describe('PlatformNavigation', () => {
  it('shows platform staff management only to superadmins', () => {
    const { rerender } = render(<PlatformNavigation role="superadmin" />);
    expect(screen.getByRole('link', { name: 'Administrators' })).toBeInTheDocument();

    rerender(<PlatformNavigation role="admin" />);
    expect(screen.queryByRole('link', { name: 'Administrators' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Audit log' })).toBeInTheDocument();

    rerender(<PlatformNavigation role="support" />);
    expect(screen.queryByRole('link', { name: 'Administrators' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Audit log' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tenants' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Security' })).toBeInTheDocument();
  });
});
