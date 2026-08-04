'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, LoaderCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getPlatformUsageSummary } from '@/lib/platform/client';

export function PlatformUsageWorkspace() {
  const query = useQuery({ queryKey: ['platform-usage'], queryFn: () => getPlatformUsageSummary() });
  if (query.isLoading) return <Card><CardContent className="flex min-h-32 items-center justify-center gap-2"><LoaderCircle className="size-4 animate-spin" /> Loading platform cost data</CardContent></Card>;
  if (query.isError) return <Card><CardContent className="flex min-h-32 items-center justify-center gap-2 text-sm text-destructive"><AlertTriangle className="size-4" /> Platform cost data is unavailable</CardContent></Card>;
  const rows = query.data?.breakdown || [];
  const total = rows.reduce((sum, row) => sum + Number(row.provider_cost_usd || 0), 0);
  return <Card><CardHeader><CardTitle>Platform provider cost</CardTitle></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Total provider cost</p><p className="text-2xl font-bold">${total.toFixed(4)}</p></div><div><p className="text-xs text-muted-foreground">Requests</p><p className="text-2xl font-bold">{rows.reduce((sum, row) => sum + Number(row.request_count || 0), 0)}</p></div><div><p className="text-xs text-muted-foreground">Tenants reporting usage</p><p className="text-2xl font-bold">{new Set(rows.map((row) => row.tenant_id)).size}</p></div></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[42rem] text-left text-xs"><thead className="border-y bg-surface-subtle text-muted-foreground"><tr><th className="px-3 py-2">Tenant</th><th className="px-3 py-2">Provider/model</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Requests</th><th className="px-3 py-2 text-right">Cost</th></tr></thead><tbody className="divide-y">{rows.slice(0, 50).map((row) => <tr key={`${row.tenant_id}-${row.usage_day}-${row.provider}-${row.model}-${row.status}`}><td className="px-3 py-2 font-medium">{row.tenant_name}</td><td className="px-3 py-2">{row.provider} / {row.model || 'unknown'}</td><td className="px-3 py-2">{row.status}</td><td className="px-3 py-2 text-right">{row.request_count}</td><td className="px-3 py-2 text-right">${Number(row.provider_cost_usd || 0).toFixed(4)}</td></tr>)}</tbody></table></div></CardContent></Card>;
}
