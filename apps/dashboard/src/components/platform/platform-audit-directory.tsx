'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileClock, Filter, Search, ShieldCheck } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getPlatformAuditLogs, getPlatformTenants, type PlatformAuditFilters, type PlatformAuditLog, type PlatformTenantSummary } from '@/lib/platform/client';

const selectClassName = 'h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/25';

export function PlatformAuditDirectory() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [actionInput, setActionInput] = useState('');
  const [actorInput, setActorInput] = useState<PlatformAuditFilters['actor_type']>('');
  const [tenantId, setTenantId] = useState('');
  const [tenantLookup, setTenantLookup] = useState('');
  const [selectedTenant, setSelectedTenant] = useState<PlatformTenantSummary | null>(null);
  const [filters, setFilters] = useState<PlatformAuditFilters>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const deferredLookup = useDeferredValue(tenantLookup);
  const tenantsQuery = useQuery({ queryKey: ['platform-audit-tenant-options', deferredLookup], queryFn: () => getPlatformTenants(1, deferredLookup) });
  const auditQuery = useQuery({ queryKey: ['platform-global-audit', page, filters], queryFn: () => getPlatformAuditLogs({ ...filters, page }) });
  const logs = auditQuery.data?.audit_logs || [];

  const applyFilters = () => {
    setPage(1);
    setFilters({ search: searchInput.trim(), action: actionInput.trim(), actor_type: actorInput, tenant_id: tenantId || undefined });
  };
  const tenantOptions = selectedTenant && !tenantsQuery.data?.tenants.some((tenant) => tenant.id === selectedTenant.id)
    ? [selectedTenant, ...(tenantsQuery.data?.tenants || [])]
    : tenantsQuery.data?.tenants || [];

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3"><Summary label="Matching events" value={String(auditQuery.data?.total || 0)} icon={FileClock} /><Summary label="Platform actions on page" value={String(logs.filter((log) => log.actor_type === 'platform_admin').length)} icon={ShieldCheck} primary /><Summary label="Tenant actions on page" value={String(logs.filter((log) => log.actor_type === 'tenant_user').length)} icon={Filter} /></div>
    <Card>
      <CardHeader className="border-b"><CardTitle>Administrative activity</CardTitle><CardDescription>Search immutable tenant and platform control-plane events.</CardDescription></CardHeader>
      <CardContent className="p-0">
        <form className="grid gap-3 border-b p-4 lg:grid-cols-[minmax(14rem,1.4fr)_minmax(11rem,1fr)_10rem_minmax(11rem,1fr)_auto] lg:items-end" onSubmit={(event) => { event.preventDefault(); applyFilters(); }}>
          <Field label="Search activity" htmlFor="audit_search"><div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input id="audit_search" className="h-9 pl-9 text-xs" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Reason, action, tenant, request ID" /></div></Field>
          <Field label="Tenant" htmlFor="audit_tenant_lookup"><Input id="audit_tenant_lookup" className="h-9 text-xs" value={tenantLookup} onChange={(event) => setTenantLookup(event.target.value)} placeholder="Find company or domain" /><select aria-label="Selected tenant" className={`${selectClassName} mt-2`} value={tenantId} onChange={(event) => { const id = event.target.value; setTenantId(id); setSelectedTenant(tenantOptions.find((tenant) => tenant.id === id) || null); }}><option value="">All tenants</option>{tenantOptions.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name} · {tenant.domain}</option>)}</select></Field>
          <Field label="Actor" htmlFor="audit_actor"><select id="audit_actor" className={selectClassName} value={actorInput} onChange={(event) => setActorInput(event.target.value as PlatformAuditFilters['actor_type'])}><option value="">All actors</option><option value="platform_admin">Platform staff</option><option value="tenant_user">Tenant user</option><option value="system">System</option></select></Field>
          <Field label="Action contains" htmlFor="audit_action"><Input id="audit_action" className="h-9 text-xs" value={actionInput} onChange={(event) => setActionInput(event.target.value)} placeholder="tenant.suspended" /></Field>
          <Button size="sm" type="submit"><Filter className="size-4" /> Apply</Button>
        </form>

        {auditQuery.isLoading ? <div className="h-96 animate-pulse bg-surface-muted/40" /> : auditQuery.isError ? <div role="alert" className="m-4 rounded-md border border-danger/25 bg-danger-soft p-4 text-xs text-danger">{getApiErrorMessage(auditQuery.error, 'Audit activity could not be loaded.')}</div> : logs.length ? <div className="divide-y">{logs.map((entry) => <AuditEntry key={entry.id} entry={entry} expanded={expanded === entry.id} onToggle={() => setExpanded(expanded === entry.id ? null : entry.id)} />)}</div> : <div className="py-14 text-center"><FileClock className="mx-auto size-7 text-muted-foreground" /><p className="mt-3 text-sm font-semibold">No audit events found</p><p className="mt-1 text-xs text-muted-foreground">Adjust the active filters and search again.</p></div>}
        <div className="flex items-center justify-between border-t px-4 py-3"><p className="text-[0.6875rem] text-muted-foreground">Page {auditQuery.data?.page || page} · {auditQuery.data?.total || 0} events</p><div className="flex gap-1"><Button size="icon-sm" variant="outline" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="icon-sm" variant="outline" aria-label="Next page" disabled={!auditQuery.data || page * auditQuery.data.limit >= auditQuery.data.total} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div></div>
      </CardContent>
    </Card>
  </div>;
}

function AuditEntry({ entry, expanded, onToggle }: { entry: PlatformAuditLog; expanded: boolean; onToggle: () => void }) {
  return <article><div className="grid gap-3 px-4 py-4 sm:grid-cols-[10rem_minmax(12rem,1fr)_minmax(11rem,0.8fr)_minmax(12rem,1fr)_2rem] sm:items-center"><div><p className="text-xs font-medium">{new Date(entry.created_at).toLocaleDateString()}</p><p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{new Date(entry.created_at).toLocaleTimeString()}</p></div><div className="min-w-0"><p className="truncate text-xs font-semibold">{actionLabel(entry.action)}</p><p className="mt-0.5 truncate font-mono text-[0.625rem] text-muted-foreground">{entry.action}</p></div><div className="min-w-0"><Badge variant={entry.actor_type === 'platform_admin' ? 'default' : entry.actor_type === 'tenant_user' ? 'success' : 'neutral'}>{actorLabel(entry.actor_type)}</Badge><p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">{entry.actor_email || entry.actor_id || 'Automated process'}</p></div><div className="min-w-0"><p className="truncate text-xs font-medium">{entry.tenant_name || 'Platform control plane'}</p><p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">{entry.reason || 'No reason recorded'}</p></div><Button size="icon-sm" variant="ghost" aria-label={`${expanded ? 'Collapse' : 'Inspect'} ${entry.action}`} onClick={onToggle}>{expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</Button></div>{expanded && <div className="border-t bg-surface-subtle px-4 py-4"><dl className="grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4"><Detail label="Target" value={`${entry.target_type}${entry.target_id ? ` · ${entry.target_id}` : ''}`} /><Detail label="Tenant" value={entry.tenant_domain || entry.tenant_id || 'Platform-wide'} /><Detail label="Request ID" value={entry.request_id || 'Not recorded'} mono /><Detail label="Source IP" value={entry.ip_address || 'Not recorded'} mono /></dl><div className="mt-4 grid gap-3 lg:grid-cols-2"><State label="Previous state" value={entry.previous_state} /><State label="New state" value={entry.new_state} /></div></div>}</article>;
}

function State({ label, value }: { label: string; value: Record<string, unknown> | null }) { return <div><p className="mb-2 text-[0.6875rem] font-semibold text-muted-foreground">{label}</p><pre className="max-h-64 overflow-auto rounded-md border bg-background p-3 font-mono text-[0.6875rem] leading-5 text-foreground">{value ? JSON.stringify(value, null, 2) : 'No state recorded'}</pre></div>; }
function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) { return <div className="min-w-0"><dt className="text-[0.6875rem] text-muted-foreground">{label}</dt><dd className={`mt-1 break-all ${mono ? 'font-mono text-[0.6875rem]' : 'font-medium'}`}>{value}</dd></div>; }
function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) { return <div className="space-y-2"><Label className="text-xs" htmlFor={htmlFor}>{label}</Label>{children}</div>; }
function Summary({ label, value, icon: Icon, primary }: { label: string; value: string; icon: typeof FileClock; primary?: boolean }) { return <Card><CardContent className="flex items-center gap-3 p-4"><span className={`grid size-9 place-items-center rounded-md ${primary ? 'bg-primary-soft text-primary' : 'bg-surface-muted text-muted-foreground'}`}><Icon className="size-4.5" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-lg font-semibold">{value}</p></div></CardContent></Card>; }
function actionLabel(action: string) { return action.split('.').map((part) => part.replace(/^./, (letter) => letter.toUpperCase())).join(' '); }
function actorLabel(actor: PlatformAuditLog['actor_type']) { return actor === 'platform_admin' ? 'Platform staff' : actor === 'tenant_user' ? 'Tenant user' : 'System'; }
