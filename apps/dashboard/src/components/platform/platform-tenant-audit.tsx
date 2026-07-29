'use client';

import { useQuery } from '@tanstack/react-query';
import { FileClock, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getPlatformTenantAuditLogs } from '@/lib/platform/client';

export function PlatformTenantAudit({ tenantId }: { tenantId: string }) {
  const auditQuery = useQuery({ queryKey: ['platform-audit-logs', tenantId], queryFn: () => getPlatformTenantAuditLogs(tenantId) });
  return <Card><CardHeader><CardTitle>Recent audit activity</CardTitle><CardDescription>Latest tenant and platform administrative events.</CardDescription></CardHeader><CardContent className="p-0">{auditQuery.isLoading ? <div className="h-52 animate-pulse bg-surface-muted/40" /> : auditQuery.isError ? <div role="alert" className="m-4 rounded-md border border-danger/25 bg-danger-soft p-4 text-xs text-danger">{getApiErrorMessage(auditQuery.error, 'Audit activity could not be loaded.')}</div> : auditQuery.data?.audit_logs.length ? <ol className="divide-y">{auditQuery.data.audit_logs.map((entry) => <li key={entry.id} className="flex gap-3 px-5 py-4"><span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary-soft text-primary"><FileClock className="size-4" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-semibold">{actionLabel(entry.action)}</p><Badge variant={entry.actor_type === 'platform_admin' ? 'default' : 'neutral'}>{entry.actor_type === 'platform_admin' ? 'Platform admin' : 'Tenant activity'}</Badge></div><p className="mt-1 text-[0.6875rem] leading-5 text-muted-foreground">{entry.reason || 'No reason recorded.'}</p><p className="mt-1 text-[0.625rem] text-muted-foreground">{new Date(entry.created_at).toLocaleString()}</p></div></li>)}</ol> : <div className="py-10 text-center"><ShieldCheck className="mx-auto size-6 text-muted-foreground" /><p className="mt-3 text-xs font-semibold">No audit activity</p></div>}</CardContent></Card>;
}

function actionLabel(action: string) { return action.split('.').map((part) => part.replace(/^./, (letter) => letter.toUpperCase())).join(' '); }
