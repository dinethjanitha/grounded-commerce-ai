import { Gauge, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { PlatformLogoutButton } from './platform-logout-button';
import type { PlatformProfile } from '@/lib/platform/types';

export function PlatformShell({ profile, children }: Readonly<{ profile: PlatformProfile; children: React.ReactNode }>) {
  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden border-r bg-sidebar p-4 text-sidebar-foreground lg:flex lg:flex-col">
        <Link href="/platform" className="flex items-center gap-3 rounded-md px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="grid size-9 place-items-center rounded-md bg-primary text-primary-foreground"><ShieldCheck className="size-4.5" aria-hidden="true" /></span>
          <span><span className="block text-sm font-bold">AI SaaS</span><span className="block text-[0.6875rem] text-sidebar-muted-foreground">Control Plane</span></span>
        </Link>
        <nav className="mt-8" aria-label="Platform navigation">
          <Link href="/platform" aria-current="page" className="flex h-9 items-center gap-3 rounded-md bg-sidebar-accent px-3 text-xs font-semibold text-sidebar-accent-foreground"><Gauge className="size-4" aria-hidden="true" /> Overview</Link>
        </nav>
        <div className="mt-auto border-t border-sidebar-border pt-4">
          <p className="truncate px-2 text-xs font-semibold">{profile.admin.email}</p>
          <p className="mt-1 px-2 text-[0.625rem] uppercase text-sidebar-muted-foreground">Superadmin</p>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex h-16 items-center justify-between border-b bg-surface px-4 sm:px-6">
          <div><p className="text-sm font-semibold">Platform Control Plane</p><p className="text-[0.6875rem] text-muted-foreground lg:hidden">{profile.admin.email}</p></div>
          <PlatformLogoutButton />
        </header>
        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
