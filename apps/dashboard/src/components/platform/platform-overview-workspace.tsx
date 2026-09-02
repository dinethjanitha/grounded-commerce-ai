'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, Building2, CheckCircle2, Clock3, LoaderCircle, Server, Search } from 'lucide-react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getPlatformFailures, getPlatformOverview } from '@/lib/platform/client';
import { getApiErrorMessage } from '@/lib/auth/client';

export function PlatformOverviewWorkspace() {
  const query = useQuery({ queryKey: ['platform-overview'], queryFn: getPlatformOverview, refetchInterval: 30_000 });
  if (query.isLoading) return <Card><CardContent className="flex min-h-40 items-center justify-center gap-2 text-sm"><LoaderCircle className="size-4 animate-spin" /> Loading platform health</CardContent></Card>;
  if (query.isError) return <Card><CardContent role="alert" className="flex min-h-40 items-center gap-2 text-sm text-danger"><AlertTriangle className="size-4" /> {getApiErrorMessage(query.error, 'Platform health is unavailable.')}</CardContent></Card>;
  const data = query.data;
  if (!data) return <Card><CardContent role="alert" className="flex min-h-40 items-center gap-2 text-sm text-muted-foreground">Platform health returned no data.</CardContent></Card>;
  const successRate = data.activity.requests ? Math.round((data.activity.completed / data.activity.requests) * 100) : 100;
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric icon={Building2} label="Total tenants" value={data.tenants.total.toLocaleString()} detail={`${data.tenants.active} active`} />
      <Metric icon={Activity} label="Requests (24h)" value={data.activity.requests.toLocaleString()} detail={`${successRate}% completed`} />
      <Card><CardContent className="flex items-center gap-3 p-4"><span className={`grid size-9 place-items-center rounded-md ${data.activity.failed ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary'}`}><AlertTriangle className="size-4.5" /></span><div><p className="text-[0.6875rem] text-muted-foreground">Failed requests</p><p className="mt-0.5 text-xl font-semibold">{data.activity.failed.toLocaleString()}</p>{data.activity.failed ? <Link href="/platform/failures" className="mt-1 inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-primary hover:underline"><Search className="size-3" /> View failures</Link> : <p className="mt-1 text-[0.6875rem] text-muted-foreground">No failures recorded</p>}</div></CardContent></Card>
      <Metric icon={Clock3} label="Average latency" value={`${Math.round(data.activity.average_latency_ms)} ms`} detail="Last 24 hours" />
    </div>
    <Card><CardHeader className="border-b"><CardTitle className="flex items-center gap-2"><Server className="size-4" /> Service health</CardTitle></CardHeader><CardContent className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">{data.services.map((service) => <div key={service.name} className="flex items-center justify-between rounded-md border p-3"><div><p className="text-xs font-semibold">{service.name}</p><p className="mt-1 text-[0.6875rem] text-muted-foreground">{service.detail}</p></div>{service.status === 'ok' ? <CheckCircle2 className="size-4 text-success" aria-label="Healthy" /> : <AlertTriangle className="size-4 text-warning" aria-label="Degraded" />}</div>)}</CardContent></Card>
  </div>;
}

function Metric({ icon: Icon, label, value, detail, warning = false }: { icon: typeof Activity; label: string; value: string; detail: string; warning?: boolean }) { return <Card><CardContent className="flex items-center gap-3 p-4"><span className={`grid size-9 place-items-center rounded-md ${warning ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary'}`}><Icon className="size-4.5" aria-hidden="true" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-xl font-semibold">{value}</p><p className="mt-1 text-[0.6875rem] text-muted-foreground">{detail}</p></div></CardContent></Card>; }
