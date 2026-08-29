'use client';

import { BadgeDollarSign, Building2, FileClock, Gauge, ShieldCheck, UsersRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const items = [
  { href: '/platform', label: 'Overview', icon: Gauge, exact: true },
  { href: '/platform/tenants', label: 'Tenants', icon: Building2, exact: false },
  { href: '/platform/plans', label: 'Plans & pricing', icon: BadgeDollarSign, exact: false, hiddenForSupport: true },
  { href: '/platform/audit-logs', label: 'Audit log', icon: FileClock, exact: false, hiddenForSupport: true },
  { href: '/platform/administrators', label: 'Administrators', icon: UsersRound, exact: false, superadminOnly: true },
  { href: '/platform/security', label: 'Security', icon: ShieldCheck, exact: false },
] as const;

export function PlatformNavigation({ role, mobile = false }: { role: 'superadmin' | 'admin' | 'support'; mobile?: boolean }) {
  const pathname = usePathname();
  return (
    <nav className={cn(mobile ? 'flex gap-1 overflow-x-auto' : 'mt-8 space-y-1')} aria-label={mobile ? 'Mobile platform navigation' : 'Platform navigation'}>
      {items.filter((item) => (!('superadminOnly' in item) || !item.superadminOnly || role === 'superadmin') && (!('hiddenForSupport' in item) || !item.hiddenForSupport || role !== 'support')).map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-xs font-semibold transition-colors', mobile ? (active ? 'bg-primary-soft text-primary' : 'text-muted-foreground hover:bg-surface-muted hover:text-foreground') : (active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'))}><Icon className="size-4" aria-hidden="true" />{label}</Link>;
      })}
    </nav>
  );
}
