'use client';

import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronLeft, ChevronRight, ExternalLink, Search, ShieldAlert, UsersRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getPlatformTenants, type PlatformTenantSummary } from '@/lib/platform/client';
import { cn } from '@/lib/utils';

export function PlatformTenantDirectory() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const tenantsQuery = useQuery({ queryKey: ['platform-tenants', page, search], queryFn: () => getPlatformTenants(page, search) });
  const tenants = tenantsQuery.data?.tenants || [];
  const active = tenants.filter((tenant) => tenant.status === 'active').length;
  const attention = tenants.filter((tenant) => tenant.status !== 'active').length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Summary icon={Building2} label="Tenants in results" value={String(tenantsQuery.data?.total || 0)} />
        <Summary icon={UsersRound} label="Active on page" value={String(active)} healthy />
        <Summary icon={ShieldAlert} label="Need attention" value={String(attention)} warning={attention > 0} />
      </div>

      <Card>
        <CardHeader className="border-b"><CardTitle>Tenant directory</CardTitle><CardDescription>Find companies and inspect their current platform state.</CardDescription></CardHeader>
        <CardContent className="p-0">
          <form className="flex flex-col gap-2 border-b p-4 sm:flex-row" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
            <div className="relative max-w-lg flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input aria-label="Search tenants" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search company name or domain" className="h-9 pl-9" /></div>
            <Button size="sm" variant="outline" type="submit">Search</Button>
          </form>

          {tenantsQuery.isLoading ? <div className="h-80 animate-pulse bg-surface-muted/40" /> : tenantsQuery.isError ? <div role="alert" className="m-4 rounded-md border border-danger/25 bg-danger-soft p-4 text-xs text-danger">{getApiErrorMessage(tenantsQuery.error, 'Tenants could not be loaded.')}</div> : <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[54rem] text-left">
                <thead className="bg-surface-subtle text-[0.625rem] uppercase text-muted-foreground"><tr><th className="px-4 py-3 font-semibold">Company</th><th className="px-4 py-3 font-semibold">Industry</th><th className="px-4 py-3 font-semibold">Plan</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">Users</th><th className="px-4 py-3 font-semibold">Created</th><th className="px-4 py-3 text-right font-semibold">Details</th></tr></thead>
                <tbody className="divide-y">{tenants.map((tenant) => <TenantRow key={tenant.id} tenant={tenant} />)}</tbody>
              </table>
              {tenants.length === 0 && <div className="py-12 text-center"><Building2 className="mx-auto size-7 text-muted-foreground" aria-hidden="true" /><p className="mt-3 text-sm font-semibold">No tenants found</p><p className="mt-1 text-xs text-muted-foreground">Try a different company name or domain.</p></div>}
            </div>
            <div className="flex items-center justify-between border-t px-4 py-3"><p className="text-[0.6875rem] text-muted-foreground">Page {tenantsQuery.data?.page || 1} · {tenantsQuery.data?.total || 0} tenants</p><div className="flex gap-1"><Button size="icon-sm" variant="outline" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="icon-sm" variant="outline" aria-label="Next page" disabled={!tenantsQuery.data || page * tenantsQuery.data.limit >= tenantsQuery.data.total} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div></div>
          </>}
        </CardContent>
      </Card>
    </div>
  );
}

function TenantRow({ tenant }: { tenant: PlatformTenantSummary }) {
  return <tr className="text-xs"><td className="px-4 py-3"><p className="font-semibold">{tenant.name}</p><p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{tenant.domain}</p></td><td className="px-4 py-3 capitalize text-muted-foreground">{tenant.vertical}</td><td className="px-4 py-3"><Badge variant="neutral" className="capitalize">{tenant.plan_tier}</Badge></td><td className="px-4 py-3"><StatusBadge status={tenant.status} /></td><td className="px-4 py-3 text-muted-foreground">{Number(tenant.user_count).toLocaleString()}</td><td className="px-4 py-3 text-muted-foreground">{new Date(tenant.created_at).toLocaleDateString()}</td><td className="px-4 py-3 text-right"><Button size="icon-sm" variant="ghost" asChild><Link href={`/platform/tenants/${tenant.id}`} aria-label={`View ${tenant.name}`} title="View tenant"><ExternalLink className="size-4" /></Link></Button></td></tr>;
}

export function StatusBadge({ status }: { status: PlatformTenantSummary['status'] }) {
  return <Badge variant={status === 'active' ? 'success' : status === 'suspended' ? 'warning' : 'danger'} className="capitalize">{status}</Badge>;
}

function Summary({ icon: Icon, label, value, healthy, warning }: { icon: typeof Building2; label: string; value: string; healthy?: boolean; warning?: boolean }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className={cn('grid size-9 place-items-center rounded-md', healthy ? 'bg-success-soft text-success' : warning ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary')}><Icon className="size-4.5" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-lg font-semibold">{value}</p></div></CardContent></Card>;
}
