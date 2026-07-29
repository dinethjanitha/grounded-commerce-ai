import { ArrowLeft, FileClock, LockKeyhole, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { ThemeToggle } from '@/components/theme/theme-toggle';

export function PlatformAuthShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(20rem,0.72fr)_minmax(30rem,1fr)]">
      <aside className="hidden border-r bg-sidebar px-10 py-9 text-sidebar-foreground lg:flex lg:flex-col xl:px-14">
        <Link href="/platform/login" className="inline-flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Platform control plane sign in">
          <span className="grid size-9 place-items-center rounded-md bg-primary text-primary-foreground"><ShieldCheck className="size-4.5" aria-hidden="true" /></span>
          <span><span className="block text-sm font-bold">AI SaaS</span><span className="block text-[0.6875rem] text-sidebar-muted-foreground">Platform Control Plane</span></span>
        </Link>

        <div className="my-auto max-w-md py-12">
          <span className="inline-flex items-center gap-2 rounded-md border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-sidebar-muted-foreground"><LockKeyhole className="size-4 text-warning" aria-hidden="true" /> Restricted operations</span>
          <h1 className="mt-6 text-4xl font-bold leading-tight">Platform administration</h1>
          <p className="mt-4 text-sm leading-7 text-sidebar-muted-foreground">Authorized operations access for tenant governance and security review.</p>
          <div className="mt-8 space-y-3 border-t border-white/10 pt-6 text-xs text-sidebar-muted-foreground">
            <p className="flex items-center gap-3"><ShieldCheck className="size-4 text-success" aria-hidden="true" /> Mandatory authenticator verification</p>
            <p className="flex items-center gap-3"><FileClock className="size-4 text-primary" aria-hidden="true" /> Administrative actions are audited</p>
          </div>
        </div>

        <p className="text-[0.6875rem] text-sidebar-muted-foreground">Restricted to authorized platform administrators</p>
      </aside>

      <section className="flex min-h-screen flex-col">
        <header className="flex h-16 items-center justify-between border-b px-5 sm:px-8">
          <Link href="/login" className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden="true" /> Company console</Link>
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </section>
    </main>
  );
}
