import { KeyRound, ShieldCheck, UserRoundCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/layout/page-header';
import { getPlatformProfile } from '@/lib/platform/cookies';
import { PlatformUsageWorkspace } from '@/components/platform/platform-usage-workspace';
import { PlatformOverviewWorkspace } from '@/components/platform/platform-overview-workspace';

export const metadata = { title: 'Platform control plane' };

export default async function PlatformOverviewPage() {
  const profile = await getPlatformProfile();
  const states = [
    { icon: ShieldCheck, label: 'Session', value: 'Active', tone: 'bg-success-soft text-success' },
    { icon: KeyRound, label: 'MFA policy', value: 'Required', tone: 'bg-warning-soft text-warning' },
    { icon: UserRoundCheck, label: 'Access role', value: profile?.admin.role || 'Unknown', tone: 'bg-primary-soft text-primary' },
  ];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Platform operations" title="Control plane" description="Administrative access is active for this session." />
      <div className="grid gap-3 sm:grid-cols-3">
        {states.map(({ icon: Icon, label, value, tone }) => <Card key={label}><CardContent className="flex items-center gap-3 p-4"><span className={`grid size-9 place-items-center rounded-md ${tone}`}><Icon className="size-4.5" aria-hidden="true" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-sm font-semibold">{value}</p></div></CardContent></Card>)}
      </div>
      <PlatformOverviewWorkspace />
      <section className="border-t pt-6">
        <h2 className="text-sm font-semibold">Administrator identity</h2>
        <dl className="mt-4 grid max-w-2xl gap-x-8 gap-y-4 text-xs sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Email</dt><dd className="mt-1 font-medium">{profile?.admin.email}</dd></div>
          <div><dt className="text-muted-foreground">Administrator ID</dt><dd className="mt-1 break-all font-mono text-[0.6875rem]">{profile?.admin.id}</dd></div>
        </dl>
      </section>
      {profile?.admin.role !== 'support' && <PlatformUsageWorkspace />}
    </div>
  );
}
