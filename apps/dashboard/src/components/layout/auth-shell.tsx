import { Activity, ArrowLeft, CheckCircle2, MessageSquareText, ShieldCheck, Zap } from 'lucide-react';
import Link from 'next/link';
import { BrandMark } from '@/components/brand/brand-mark';
import { ThemeToggle } from '@/components/theme/theme-toggle';

const trustPoints = [
  'Tenant-isolated data and permissions',
  'Protected sessions and optional MFA',
  'Traceable security activity',
];

export function AuthShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,0.9fr)_minmax(28rem,0.72fr)]">
      <section className="relative hidden overflow-hidden border-r bg-sidebar px-10 py-8 text-sidebar-foreground lg:flex lg:flex-col xl:px-14 xl:py-10">
        <BrandMark inverse />

        <div className="my-auto max-w-xl py-12">
          <div className="inline-flex items-center gap-2 rounded-md border border-white/8 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-sidebar-muted-foreground"><ShieldCheck className="size-4 text-primary" aria-hidden="true" /> Secure customer operations</div>
          <h1 className="mt-6 max-w-lg text-4xl font-bold leading-tight xl:text-5xl">Operate every customer conversation with confidence.</h1>
          <p className="mt-4 max-w-lg text-sm leading-7 text-sidebar-muted-foreground">One focused workspace for AI conversations, team access, account security, and company administration.</p>

          <div className="mt-9 grid max-w-lg grid-cols-3 gap-3">
            <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3"><MessageSquareText className="size-4 text-primary" aria-hidden="true" /><p className="mt-4 text-xl font-bold">2.8k</p><p className="mt-1 text-[0.625rem] text-sidebar-muted-foreground">Conversations</p></div>
            <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3"><Zap className="size-4 text-warning" aria-hidden="true" /><p className="mt-4 text-xl font-bold">87%</p><p className="mt-1 text-[0.625rem] text-sidebar-muted-foreground">AI resolved</p></div>
            <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3"><Activity className="size-4 text-success" aria-hidden="true" /><p className="mt-4 text-xl font-bold">99.9%</p><p className="mt-1 text-[0.625rem] text-sidebar-muted-foreground">Availability</p></div>
          </div>

          <ul className="mt-8 grid gap-3 text-xs text-sidebar-muted-foreground xl:grid-cols-2">
            {trustPoints.map((point) => <li key={point} className="flex items-center gap-2"><CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" /> {point}</li>)}
          </ul>
        </div>

        <p className="text-[0.6875rem] text-sidebar-muted-foreground">© 2026 AI SaaS Console</p>
      </section>

      <section className="flex min-h-screen flex-col bg-background">
        <header className="flex h-16 items-center justify-between border-b px-5 sm:px-8">
          <BrandMark className="lg:hidden" />
          <Link href="/dashboard" className="hidden items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"><ArrowLeft className="size-4" aria-hidden="true" /> Back to console</Link>
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-lg">{children}</div>
        </div>
      </section>
    </main>
  );
}
