'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, LoaderCircle, PauseCircle, PlayCircle, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { changePlatformTenantPlan, changePlatformTenantStatus, convertPlatformTenantTrial, endPlatformTenantTrial, extendPlatformTenantTrial, getPlatformPlans, getPlatformTenantTrial, grantPlatformTenantTrial, type PlatformTenantDetail } from '@/lib/platform/client';
import {
  platformPlanChangeSchema, platformStatusChangeSchema,
  type PlatformPlanChangeValues, type PlatformStatusChangeValues,
} from '@/lib/platform/schemas';

type StatusTarget = 'active' | 'suspended' | 'closed';
const selectClassName = 'h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/25';

export function PlatformTenantControls({ tenant }: { tenant: PlatformTenantDetail }) {
  const queryClient = useQueryClient();
  const [planOpen, setPlanOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<StatusTarget | null>(null);
  const trialQuery = useQuery({ queryKey: ['platform-tenant-trial', tenant.id], queryFn: () => getPlatformTenantTrial(tenant.id) });
  const [trialOpen, setTrialOpen] = useState(false);
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['platform-tenant', tenant.id] }),
      queryClient.invalidateQueries({ queryKey: ['platform-tenants'] }),
      queryClient.invalidateQueries({ queryKey: ['platform-audit-logs', tenant.id] }),
    ]);
  };

  return (
    <Card>
      <CardHeader><CardTitle>Tenant controls</CardTitle><CardDescription>Subscription and access changes are recorded in the administrative audit log.</CardDescription></CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-col justify-between gap-3 border-b pb-5 sm:flex-row sm:items-center">
          <div><p className="text-xs font-semibold">Subscription plan</p><p className="mt-1 text-[0.6875rem] leading-5 text-muted-foreground">Current plan: <span className="capitalize">{tenant.plan_tier}</span>. Changing it requires tenant users to sign in again.</p></div>
          <Button size="sm" variant="outline" disabled={tenant.status === 'closed'} onClick={() => setPlanOpen(true)}><RefreshCw className="size-4" /> Change plan</Button>
        </div>

        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div><p className="text-xs font-semibold">Company access</p><p className="mt-1 max-w-2xl text-[0.6875rem] leading-5 text-muted-foreground">Suspension blocks sign-in and revokes active sessions and API keys. Reactivation does not restore revoked credentials.</p></div>
          <div className="flex flex-wrap gap-2">
            {tenant.status === 'active' && <Button size="sm" variant="outline" onClick={() => setStatusTarget('suspended')}><PauseCircle className="size-4" /> Suspend</Button>}
            {tenant.status === 'suspended' && <Button size="sm" variant="outline" onClick={() => setStatusTarget('active')}><PlayCircle className="size-4" /> Reactivate</Button>}
            {tenant.status !== 'closed' && <Button size="sm" variant="destructive" onClick={() => setStatusTarget('closed')}><AlertTriangle className="size-4" /> Close tenant</Button>}
            {tenant.status === 'closed' && <p className="rounded-md bg-danger-soft px-3 py-2 text-xs font-semibold text-danger">Tenant permanently closed</p>}
          </div>
        </div>
        <div className="flex flex-col justify-between gap-3 border-t pt-5 sm:flex-row sm:items-center"><div><p className="text-xs font-semibold">Trial access</p><p className="mt-1 text-[0.6875rem] leading-5 text-muted-foreground">{trialQuery.data?.status === 'trialing' && trialQuery.data.trial_ends_at ? `${trialQuery.data.plan_tier} trial ends ${new Date(trialQuery.data.trial_ends_at).toLocaleDateString()}.` : 'No active trial for this tenant.'}</p></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={tenant.status === 'closed'} onClick={() => setTrialOpen(true)}><RefreshCw className="size-4" /> Grant trial</Button>{trialQuery.data?.status === 'trialing' && <TrialActions tenantId={tenant.id} onChanged={async () => { await refresh(); await trialQuery.refetch(); }} />}</div></div>
      </CardContent>
      {planOpen && <PlanDialog tenant={tenant} onClose={() => setPlanOpen(false)} onChanged={async () => { setPlanOpen(false); await refresh(); }} />}
      {statusTarget && <StatusDialog tenant={tenant} target={statusTarget} onClose={() => setStatusTarget(null)} onChanged={async () => { setStatusTarget(null); await refresh(); }} />}
      {trialOpen && <TrialDialog tenant={tenant} onClose={() => setTrialOpen(false)} onChanged={async () => { setTrialOpen(false); await refresh(); }} />}
    </Card>
  );
}

function TrialActions({ tenantId, onChanged }: { tenantId: string; onChanged: () => Promise<void> }) { const [pending, setPending] = useState(false); const act = async (kind: 'extend'|'end'|'convert') => { const reason = window.prompt('Administrative reason (required)')?.trim(); if (!reason || reason.length < 3) return; setPending(true); try { if (kind === 'extend') await extendPlatformTenantTrial(tenantId, { days: 7, reason }); else if (kind === 'end') await endPlatformTenantTrial(tenantId, reason); else await convertPlatformTenantTrial(tenantId, reason); toast.success(kind === 'extend' ? 'Trial extended.' : kind === 'end' ? 'Trial ended.' : 'Trial converted to active.'); await onChanged(); } catch (error) { toast.error(getApiErrorMessage(error, 'Trial action failed.')); } finally { setPending(false); } }; return <><Button size="sm" variant="ghost" disabled={pending} onClick={() => act('extend')}>Extend 7 days</Button><Button size="sm" variant="ghost" disabled={pending} onClick={() => act('convert')}>Convert</Button><Button size="sm" variant="destructive" disabled={pending} onClick={() => act('end')}>End trial</Button></>; }

function TrialDialog({ tenant, onClose, onChanged }: { tenant: PlatformTenantDetail; onClose: () => void; onChanged: () => Promise<void> }) { const [plan, setPlan] = useState<string>(tenant.plan_tier); const [days, setDays] = useState('14'); const [reason, setReason] = useState(''); const mutation = useMutation({ mutationFn: () => grantPlatformTenantTrial(tenant.id, { plan_tier: plan, days: Number(days), reason }), onSuccess: onChanged, onError: (error) => toast.error(getApiErrorMessage(error, 'Trial could not be granted.')) }); return <Modal title="Grant tenant trial" description="The tenant receives the selected plan entitlements until the trial expires." onClose={onClose}><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (reason.trim().length >= 3) mutation.mutate(); }}><Field label="Plan tier" htmlFor="trial_plan"><select id="trial_plan" className={selectClassName} value={plan} onChange={(e) => setPlan(e.target.value)}><option value="starter">Starter</option><option value="pro">Pro</option><option value="enterprise">Enterprise</option></select></Field><Field label="Trial days" htmlFor="trial_days"><Input id="trial_days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} /></Field><Field label="Administrative reason" htmlFor="trial_reason"><textarea id="trial_reason" required rows={3} className="w-full rounded-md border bg-surface p-2" value={reason} onChange={(e) => setReason(e.target.value)} /></Field><DialogActions pending={mutation.isPending} onClose={onClose} submitLabel="Grant trial" /></form></Modal>; }

function PlanDialog({ tenant, onClose, onChanged }: { tenant: PlatformTenantDetail; onClose: () => void; onChanged: () => Promise<void> }) {
  const plansQuery = useQuery({ queryKey: ['platform-plans', 'tenant-assignment'], queryFn: getPlatformPlans, staleTime: 60_000 });
  const plans = (plansQuery.data || []).filter((plan) => plan.status === 'active' && plan.plan_tier !== tenant.plan_tier);
  const defaultPlan = plans[0]?.plan_tier || tenant.plan_tier;
  const form = useForm<PlatformPlanChangeValues>({ resolver: zodResolver(platformPlanChangeSchema), defaultValues: { plan_tier: defaultPlan, reason: '' } });
  const mutation = useMutation<unknown, Error, PlatformPlanChangeValues>({
    mutationFn: (values: PlatformPlanChangeValues) => changePlatformTenantPlan(tenant.id, values),
    async onSuccess() { toast.success('Tenant plan updated.'); await onChanged(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Tenant plan could not be updated.')); },
  });
  return <Modal title="Change tenant plan" description="This invalidates current tenant access tokens and requires users to sign in again." onClose={onClose}><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><Field label="New plan" htmlFor="tenant_plan" error={form.formState.errors.plan_tier?.message}><select id="tenant_plan" className={selectClassName} disabled={plansQuery.isLoading || plans.length === 0} {...form.register('plan_tier')}><option value={tenant.plan_tier}>Current plan ({tenant.plan_tier})</option>{plans.map((plan) => <option key={plan.plan_tier} value={plan.plan_tier}>{plan.display_name} ({plan.plan_tier})</option>)}</select>{plansQuery.isError && <p className="text-xs text-danger">Plans could not be loaded. Try again.</p>}{!plansQuery.isLoading && !plansQuery.isError && plans.length === 0 && <p className="text-xs text-muted-foreground">No other active plans are available.</p>}</Field><ReasonField register={form.register('reason')} error={form.formState.errors.reason?.message} /><DialogActions pending={mutation.isPending} onClose={onClose} submitLabel="Change plan" disabled={plans.length === 0} /></form></Modal>;
}

function StatusDialog({ tenant, target, onClose, onChanged }: { tenant: PlatformTenantDetail; target: StatusTarget; onClose: () => void; onChanged: () => Promise<void> }) {
  const form = useForm<PlatformStatusChangeValues>({ resolver: zodResolver(platformStatusChangeSchema), defaultValues: { reason: '' } });
  const [confirmation, setConfirmation] = useState('');
  const closing = target === 'closed';
  const mutation = useMutation({
    mutationFn: (values: PlatformStatusChangeValues) => changePlatformTenantStatus(tenant.id, target, values),
    async onSuccess() { toast.success(target === 'active' ? 'Tenant reactivated.' : target === 'suspended' ? 'Tenant suspended.' : 'Tenant closed.'); await onChanged(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Tenant status could not be updated.')); },
  });
  const title = target === 'active' ? 'Reactivate tenant' : target === 'suspended' ? 'Suspend tenant' : 'Permanently close tenant';
  const description = target === 'active' ? 'Users can sign in again, but revoked sessions and API keys remain revoked.' : target === 'suspended' ? 'Sign-in is blocked immediately. Active sessions and API keys are revoked.' : 'Closure is terminal. The company cannot be reactivated, but its records remain available for audit.';
  const confirmed = !closing || confirmation === tenant.domain;
  return <Modal title={title} description={description} onClose={onClose}><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { if (confirmed) mutation.mutate(values); })}><ReasonField register={form.register('reason')} error={form.formState.errors.reason?.message} />{closing && <Field label={`Type ${tenant.domain} to confirm`} htmlFor="close_confirmation"><Input id="close_confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" /><p className="text-[0.6875rem] leading-5 text-danger">This action cannot be undone.</p></Field>}<DialogActions pending={mutation.isPending} onClose={onClose} submitLabel={target === 'active' ? 'Reactivate tenant' : target === 'suspended' ? 'Suspend tenant' : 'Close permanently'} destructive={target !== 'active'} disabled={!confirmed} /></form></Modal>;
}

function ReasonField({ register, error }: { register: UseFormRegisterReturn<'reason'>; error?: string }) {
  return <Field label="Administrative reason" htmlFor="lifecycle_reason" error={error}><textarea id="lifecycle_reason" rows={4} className="w-full resize-y rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/25" placeholder="Record the business or security reason" {...register} /></Field>;
}

function DialogActions({ pending, onClose, submitLabel, destructive, disabled }: { pending: boolean; onClose: () => void; submitLabel: string; destructive?: boolean; disabled?: boolean }) { return <div className="flex justify-end gap-2 border-t pt-4"><Button size="sm" type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button size="sm" type="submit" variant={destructive ? 'destructive' : 'default'} disabled={pending || disabled}>{pending && <LoaderCircle className="size-4 animate-spin" />}{submitLabel}</Button></div>; }
function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: React.ReactNode }) { return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="platform-control-title"><div className="w-full max-w-lg rounded-lg border bg-surface shadow-2xl"><div className="flex items-start justify-between gap-3 border-b p-5"><div><h2 id="platform-control-title" className="text-base font-semibold">{title}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p></div><Button size="icon-sm" variant="ghost" aria-label="Close dialog" onClick={onClose}><X className="size-4" /></Button></div><div className="p-5">{children}</div></div></div>; }
function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) { return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{error && <p className="text-xs text-danger">{error}</p>}</div>; }
