'use client';

import { ChevronDown, CircleHelp, LogOut, Menu, Search, Settings, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BrandMark } from '@/components/brand/brand-mark';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { tenantNavigation, type NavigationGroup } from '@/config/navigation';
import { logout } from '@/lib/auth/client';
import { cn } from '@/lib/utils';
import { useInboxRealtime } from '@/lib/tenant/realtime-client';
import { heartbeatMyAgent, type TenantRole } from '@/lib/tenant/client';
import { NotificationMenu } from './notification-menu';

interface AppShellProps {
  children: React.ReactNode;
  navigation?: NavigationGroup[];
  tenantName?: string;
  user?: { name: string; email: string; role?: TenantRole };
}

function SidebarNavigation({ navigation, pathname, onNavigate }: { navigation: NavigationGroup[]; pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-5">
      {navigation.map((group) => (
        <div key={group.label} className="mb-7 last:mb-0">
          <p className="mb-2 px-3 text-[0.625rem] font-bold uppercase text-sidebar-muted-foreground">{group.label}</p>
          <ul className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;

              if (item.disabled) {
                return (
                  <li key={item.label}>
                    <span aria-disabled="true" className="flex cursor-not-allowed items-center gap-3 rounded-md px-3 py-2.5 text-[0.8125rem] font-medium text-sidebar-muted-foreground/55">
                      <Icon className="size-4" aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
                      <span className="size-1 rounded-full bg-sidebar-muted-foreground/50" aria-hidden="true" />
                    </span>
                  </li>
                );
              }

              const active = item.href === '/dashboard' ? pathname === item.href : pathname.startsWith(item.href);
              return (
                <li key={item.href}>
                  <Link href={item.href} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={cn('group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.8125rem] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active ? 'bg-primary text-white shadow-[0_6px_18px_rgba(22,132,255,0.22)]' : 'text-sidebar-muted-foreground hover:bg-sidebar-muted hover:text-sidebar-foreground')}>
                    <Icon className="size-4" aria-hidden="true" /> {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Sidebar({ navigation, pathname, tenantName, userName, onNavigate, onSignOut, signingOut, mobile = false }: { navigation: NavigationGroup[]; pathname: string; tenantName: string; userName: string; onNavigate?: () => void; onSignOut: () => void; signingOut: boolean; mobile?: boolean }) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center justify-between border-b border-white/6 px-5">
        <BrandMark inverse />
        {mobile && <Button variant="ghost" size="icon-sm" onClick={onNavigate} className="text-sidebar-muted-foreground hover:bg-sidebar-muted hover:text-sidebar-foreground" aria-label="Close navigation"><X className="size-4.5" aria-hidden="true" /></Button>}
      </div>

      <div className="px-4 pb-4 pt-5">
        <p className="px-1 text-xs text-sidebar-muted-foreground">Welcome back</p>
        <p className="mt-1 px-1 text-lg font-semibold">{userName}</p>
        <button type="button" className="mt-4 flex w-full items-center gap-3 rounded-md border border-white/8 bg-sidebar-muted/70 p-2.5 text-left transition-colors hover:bg-sidebar-muted">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/15 text-[0.6875rem] font-bold text-primary">AR</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold">{tenantName}</span>
            <span className="block text-[0.6875rem] text-sidebar-muted-foreground">Pro workspace</span>
          </span>
          <ChevronDown className="size-3.5 text-sidebar-muted-foreground" aria-hidden="true" />
        </button>
      </div>

      <SidebarNavigation navigation={navigation} pathname={pathname} onNavigate={onNavigate} />

      <div className="border-t border-white/6 p-3">
        <Link href="#" className="flex items-center gap-3 rounded-md px-3 py-2 text-xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-muted hover:text-sidebar-foreground"><CircleHelp className="size-4" aria-hidden="true" /> Help and support</Link>
        <Link href="/dashboard/company" className="flex items-center gap-3 rounded-md px-3 py-2 text-xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-muted hover:text-sidebar-foreground"><Settings className="size-4" aria-hidden="true" /> Settings</Link>
        <div className="mt-2 flex items-center gap-3 rounded-md border border-white/6 bg-white/[0.025] p-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[0.6875rem] font-bold text-primary">AM</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{userName}</span><span className="block truncate text-[0.625rem] text-sidebar-muted-foreground">Workspace owner</span></span>
          <button type="button" onClick={onSignOut} disabled={signingOut} aria-label="Sign out" className="rounded p-1 text-sidebar-muted-foreground hover:text-sidebar-foreground disabled:opacity-50"><LogOut className="size-3.5" aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children, navigation = tenantNavigation, tenantName = 'Acme Retail', user = { name: 'Alex Morgan', email: 'alex@acme.example' } }: AppShellProps) {
  useInboxRealtime(null);
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (user.role !== 'agent') return;
    const heartbeat = () => { void heartbeatMyAgent().catch(() => undefined); };
    heartbeat();
    const timer = window.setInterval(heartbeat, 45_000);
    return () => window.clearInterval(timer);
  }, [user.role]);

  async function handleSignOut() {
    setSigningOut(true);
    try { await logout(); } finally { window.location.assign('/login'); }
  }

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-white/6 lg:block">
        <Sidebar navigation={navigation} pathname={pathname} tenantName={tenantName} userName={user.name} onSignOut={handleSignOut} signingOut={signingOut} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <button type="button" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-label="Close navigation overlay" />
          <aside id="mobile-navigation" className="relative h-full w-[min(86vw,17rem)] shadow-2xl">
            <Sidebar navigation={navigation} pathname={pathname} tenantName={tenantName} userName={user.name} onSignOut={handleSignOut} signingOut={signingOut} mobile onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="min-h-screen lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/92 px-4 backdrop-blur-xl sm:px-6 lg:px-7">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-expanded={mobileOpen} aria-controls="mobile-navigation"><Menu className="size-5" aria-hidden="true" /></Button>

          <div className="relative max-w-xl flex-1 sm:ml-2 lg:ml-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Search workspace" placeholder="Search workspace" className="h-9 border-transparent bg-surface-muted pl-9 shadow-none hover:border-border focus-visible:border-border-strong" />
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <Badge variant="success" className="hidden border border-success/20 bg-success-soft px-2 sm:inline-flex"><span className="size-1.5 rounded-full bg-success" /> All systems operational</Badge>
            <ThemeToggle />
            <NotificationMenu />
            <button type="button" className="ml-1 flex items-center gap-2 rounded-md border border-border bg-surface p-1.5 text-left transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="grid size-7 place-items-center rounded-full bg-primary-soft text-[0.625rem] font-bold text-primary">AM</span>
              <span className="hidden min-w-0 xl:block"><span className="block max-w-28 truncate text-[0.6875rem] font-semibold">{user.name}</span><span className="block max-w-28 truncate text-[0.625rem] text-muted-foreground">{user.email}</span></span>
              <ChevronDown className="hidden size-3.5 text-muted-foreground sm:block" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[100rem] p-4 sm:p-5 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
