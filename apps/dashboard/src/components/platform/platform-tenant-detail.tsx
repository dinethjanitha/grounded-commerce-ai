'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowLeft, Building2, CalendarDays, Globe2, KeyRound, MessageSquareText, Settings2, UsersRound } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/layout/page-header';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getPlatformTenant } from '@/lib/platform/client';
import { PlatformTenantAudit } from './platform-tenant-audit';
import { PlatformTenantControls } from './platform-tenant-controls';
import { StatusBadge } from './platform-tenant-directory';

export function PlatformTenantDetailWorkspace({ tenantId, canOperate = true }: { tenantId: string; canOperate?: boolean }) {
  const tenantQuery = useQuery({ queryKey: ['platform-tenant', tenantId], queryFn: () => getPlatformTenant(tenantId) });
  if (tenantQuery.isLoading) return <div className="space-y-4"><div className="h-20 animate-pulse rounded-lg bg-surface-muted" /><div className="h-72 animate-pulse rounded-lg bg-surface-muted" /></div>;
  if (tenantQuery.isError) return <div className="space-y-4"><Button size="sm" variant="outline" asChild><Link href="/platform/tenants"><ArrowLeft className="size-4" /> Back to tenants</Link></Button><div role="alert" className="rounded-md border border-danger/25 bg-danger-soft p-4 text-xs text-danger">{getApiErrorMessage(tenantQuery.error, 'Tenant details could not be loaded.')}</div></div>;

  const tenant = tenantQuery.data!;
  const timezone = stringSetting(tenant.settings, 'timezone', 'Not configured');
  const locale = stringSetting(tenant.settings, 'locale', 'Not configured');
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Tenant operations" title={tenant.name} description={tenant.domain} actions={<Button size="sm" variant="outline" asChild><Link href="/platform/tenants"><ArrowLeft className="size-4" /> Tenant directory</Link></Button>} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Activity} label="Status"><StatusBadge status={tenant.status} /></Metric>
        <Metric icon={UsersRound} label="Registered users" value={Number(tenant.user_count).toLocaleString()} />
        <Metric icon={KeyRound} label="Active API keys" value={Number(tenant.active_api_key_count).toLocaleString()} />
        <Metric icon={MessageSquareText} label="Monthly quota" value={Number(tenant.monthly_message_quota).toLocaleString()} />
      </div>

      {tenant.status === 'suspended' && <div className="rounded-md border border-warning/30 bg-warning-soft p-4"><p className="text-xs font-semibold text-warning">Tenant suspended</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{tenant.suspended_reason || 'No suspension reason was recorded.'}</p>{tenant.suspended_at && <p className="mt-2 text-[0.6875rem] text-muted-foreground">Since {new Date(tenant.suspended_at).toLocaleString()}</p>}</div>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card><CardHeader><CardTitle>Company profile</CardTitle><CardDescription>Registered identity and subscription state.</CardDescription></CardHeader><CardContent><dl className="grid gap-x-8 gap-y-5 text-xs sm:grid-cols-2"><Detail icon={Building2} label="Company" value={tenant.name} /><Detail icon={Globe2} label="Domain" value={tenant.domain} /><Detail icon={Settings2} label="Industry" value={capitalize(tenant.vertical)} /><Detail icon={Activity} label="Plan" value={capitalize(tenant.plan_tier)} /><Detail icon={CalendarDays} label="Created" value={new Date(tenant.created_at).toLocaleString()} /><Detail icon={CalendarDays} label="Last updated" value={new Date(tenant.updated_at).toLocaleString()} /></dl></CardContent></Card>
        <Card><CardHeader><CardTitle>Workspace configuration</CardTitle><CardDescription>Read-only settings currently applied by the tenant.</CardDescription></CardHeader><CardContent><dl className="grid gap-x-8 gap-y-5 text-xs sm:grid-cols-2"><Detail icon={Globe2} label="Timezone" value={timezone} /><Detail icon={Globe2} label="Locale" value={locale} /><Detail icon={Settings2} label="Custom branding" value={Object.keys(tenant.custom_branding || {}).length ? 'Configured' : 'Not configured'} /><Detail icon={KeyRound} label="Tenant ID" value={tenant.id} mono /></dl></CardContent></Card>
      </div>
      {canOperate ? <PlatformTenantControls tenant={tenant} /> : <Card><CardHeader><CardTitle>Read-only access</CardTitle><CardDescription>Support accounts can inspect tenant state and audit activity but cannot change plans or lifecycle status.</CardDescription></CardHeader></Card>}
      <PlatformTenantAudit tenantId={tenant.id} />
    </div>
  );
}

function Metric({ icon: Icon, label, value, children }: { icon: typeof Activity; label: string; value?: string; children?: React.ReactNode }) { return <Card><CardContent className="flex items-center gap-3 p-4"><span className="grid size-9 place-items-center rounded-md bg-primary-soft text-primary"><Icon className="size-4.5" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p>{children || <p className="mt-0.5 text-lg font-semibold">{value}</p>}</div></CardContent></Card>; }
function Detail({ icon: Icon, label, value, mono }: { icon: typeof Activity; label: string; value: string; mono?: boolean }) { return <div className="flex min-w-0 gap-3"><Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className={mono ? 'mt-1 break-all font-mono text-[0.6875rem]' : 'mt-1 break-words font-medium'}>{value}</dd></div></div>; }
function stringSetting(settings: Record<string, unknown>, key: string, fallback: string) { return typeof settings?.[key] === 'string' && settings[key] ? settings[key] : fallback; }
function capitalize(value: string) { return value.replace(/^./, (letter) => letter.toUpperCase()); }
