'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Check, Files, Gauge, HardDrive, KeyRound, LoaderCircle, MessageSquare, Save, ShieldCheck, UsersRound, Zap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getTenantEntitlements, getTenantProfile, updateTenantProfile, type TenantEntitlements } from '@/lib/tenant/client';
import { companySettingsSchema, type CompanySettingsFormValues } from '@/lib/tenant/schemas';
import { cn } from '@/lib/utils';

const selectClassName = 'flex h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground shadow-sm outline-none transition-[border-color,box-shadow] focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70';
const timezones = ['UTC', 'Asia/Colombo', 'Asia/Singapore', 'Asia/Dubai', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

export function CompanyWorkspace({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const tenantQuery = useQuery({ queryKey: ['tenant-profile'], queryFn: getTenantProfile });
  const entitlementsQuery = useQuery({ queryKey: ['tenant-entitlements'], queryFn: getTenantEntitlements });
  const form = useForm<CompanySettingsFormValues>({
    resolver: zodResolver(companySettingsSchema),
    defaultValues: { name: '', domain: '', vertical: 'services', timezone: 'UTC', locale: 'en-US' },
  });

  useEffect(() => {
    const tenant = tenantQuery.data;
    if (!tenant) return;
    const timezone = typeof tenant.settings.timezone === 'string' ? tenant.settings.timezone : 'UTC';
    const locale = tenant.settings.locale === 'en-GB' || tenant.settings.locale === 'si-LK' ? tenant.settings.locale : 'en-US';
    form.reset({ name: tenant.name, domain: tenant.domain, vertical: tenant.vertical, timezone, locale });
  }, [form, tenantQuery.data]);

  const mutation = useMutation({
    mutationFn: (values: CompanySettingsFormValues) => updateTenantProfile(tenantQuery.data!, values),
    onSuccess(tenant) {
      queryClient.setQueryData(['tenant-profile'], tenant);
      form.reset({
        name: tenant.name,
        domain: tenant.domain,
        vertical: tenant.vertical,
        timezone: typeof tenant.settings.timezone === 'string' ? tenant.settings.timezone : 'UTC',
        locale: tenant.settings.locale === 'en-GB' || tenant.settings.locale === 'si-LK' ? tenant.settings.locale : 'en-US',
      });
      toast.success('Company settings updated.');
      router.refresh();
    },
    onError(error) { toast.error(getApiErrorMessage(error, 'Company settings could not be updated.')); },
  });

  if (tenantQuery.isLoading || entitlementsQuery.isLoading) return <LoadingState />;
  if (tenantQuery.isError) return <ErrorState message={getApiErrorMessage(tenantQuery.error, 'Company details could not be loaded.')} />;
  if (entitlementsQuery.isError) return <ErrorState message={getApiErrorMessage(entitlementsQuery.error, 'Plan entitlements could not be loaded.')} />;
  if (!tenantQuery.data || !entitlementsQuery.data) return null;

  const tenant = tenantQuery.data;
  const entitlements = entitlementsQuery.data;
  const configuredTimezone = typeof tenant.settings.timezone === 'string' ? tenant.settings.timezone : 'UTC';
  const statusVariant = tenant.status === 'active' ? 'success' : tenant.status === 'onboarding' ? 'warning' : 'danger';

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.55fr)]">
        <Card>
          <CardHeader className="border-b">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-md bg-primary-soft text-primary"><Building2 className="size-4.5" aria-hidden="true" /></span><div><CardTitle>Company profile</CardTitle><CardDescription>Identity used across the tenant workspace and customer-facing services.</CardDescription></div></div>
              <Badge variant={statusVariant}>{formatLabel(tenant.status)}</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            {!canManage && <div className="mb-4 flex items-start gap-2 rounded-md border border-warning/25 bg-warning-soft px-3 py-2.5 text-xs leading-5 text-warning"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />Only company owners and administrators can change these settings.</div>}
            <form className="space-y-5" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Company name" htmlFor="company_name" error={form.formState.errors.name?.message}><Input id="company_name" disabled={!canManage} {...form.register('name')} /></Field>
                <Field label="Company domain" htmlFor="company_domain" error={form.formState.errors.domain?.message}><Input id="company_domain" autoCapitalize="none" disabled={!canManage} {...form.register('domain')} /></Field>
                <Field label="Industry" htmlFor="company_vertical" error={form.formState.errors.vertical?.message}><select id="company_vertical" className={selectClassName} disabled={!canManage} {...form.register('vertical')}><option value="ecommerce">E-commerce</option><option value="hospitality">Hospitality</option><option value="services">Services</option></select></Field>
                <Field label="Timezone" htmlFor="company_timezone" error={form.formState.errors.timezone?.message}><select id="company_timezone" className={selectClassName} disabled={!canManage} {...form.register('timezone')}>{timezones.includes(configuredTimezone) ? null : <option value={configuredTimezone}>{configuredTimezone}</option>}{timezones.map((timezone) => <option key={timezone} value={timezone}>{timezone}</option>)}</select></Field>
                <Field label="Default locale" htmlFor="company_locale" error={form.formState.errors.locale?.message}><select id="company_locale" className={selectClassName} disabled={!canManage} {...form.register('locale')}><option value="en-US">English (United States)</option><option value="en-GB">English (United Kingdom)</option><option value="si-LK">Sinhala (Sri Lanka)</option></select></Field>
              </div>
              <div className="flex items-center justify-between gap-3 border-t pt-4"><p className="text-[0.6875rem] text-muted-foreground">Last updated {new Date(tenant.updated_at).toLocaleString()}</p>{canManage && <Button size="sm" type="submit" disabled={!form.formState.isDirty || mutation.isPending}>{mutation.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}Save changes</Button>}</div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Plan details</CardTitle><CardDescription>Current service tier and operational limits.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between border-b pb-4"><div><p className="text-[0.6875rem] text-muted-foreground">Current plan</p><p className="mt-1 text-lg font-semibold">{formatLabel(entitlements.plan_tier)}</p></div><span className="grid size-10 place-items-center rounded-md bg-success-soft text-success"><Zap className="size-5" aria-hidden="true" /></span></div>
            <DetailRow label="Workspace status" value={formatLabel(tenant.status)} />
            <DetailRow label="Requests per minute" value={formatNumber(entitlements.requests_per_minute)} />
            <DetailRow label="Monthly messages" value={formatNumber(entitlements.monthly_messages)} />
            <DetailRow label="Subscription" value={formatLabel(entitlements.subscription_status || 'active')} />
            {entitlements.subscription_status === 'trialing' && entitlements.trial_ends_at && <DetailRow label="Trial ends" value={new Date(entitlements.trial_ends_at).toLocaleDateString()} />}
            <DetailRow label="Created" value={new Date(tenant.created_at).toLocaleDateString()} />
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="resource-usage">
        <div className="mb-3 flex items-end justify-between gap-3"><div><h2 id="resource-usage" className="text-sm font-semibold">Resource usage</h2><p className="mt-1 text-xs text-muted-foreground">Live consumption against the current plan entitlement.</p></div><Badge variant="outline">{formatLabel(entitlements.plan_tier)} limits</Badge></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <UsageCard icon={UsersRound} label="Team members" current={entitlements.current_users} limit={entitlements.max_users} />
          <UsageCard icon={KeyRound} label="API keys" current={entitlements.current_api_keys} limit={entitlements.max_api_keys} />
          <UsageCard icon={Files} label="Documents" current={entitlements.current_documents} limit={entitlements.max_documents} />
          <UsageCard icon={HardDrive} label="Storage" current={entitlements.current_storage_bytes} limit={entitlements.storage_bytes} bytes />
        </div>
      </section>

      <Card>
        <CardHeader className="border-b"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-md bg-success-soft text-success"><Gauge className="size-4.5" aria-hidden="true" /></span><div><CardTitle>Enabled capabilities</CardTitle><CardDescription>Features available to this workspace under its current plan.</CardDescription></div></div></CardHeader>
        <CardContent className="grid gap-2 pt-4 sm:grid-cols-2 lg:grid-cols-3">{featureNames(entitlements).map((feature) => <div key={feature} className="flex items-center gap-2 rounded-md border bg-surface-subtle px-3 py-2.5 text-xs font-medium"><span className="grid size-5 place-items-center rounded-full bg-success-soft text-success"><Check className="size-3" aria-hidden="true" /></span>{formatLabel(feature)}</div>)}{featureNames(entitlements).length === 0 && <p className="text-xs text-muted-foreground">No optional capabilities are enabled for this plan.</p>}</CardContent>
      </Card>
    </div>
  );
}

function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) { return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{error && <p className="text-xs text-danger">{error}</p>}</div>; }
function DetailRow({ label, value }: { label: string; value: string }) { return <div className="flex items-center justify-between gap-3 text-xs"><span className="text-muted-foreground">{label}</span><span className="font-semibold">{value}</span></div>; }
function UsageCard({ icon: Icon, label, current, limit, bytes = false }: { icon: typeof UsersRound; label: string; current: number | string; limit: number | string; bytes?: boolean }) { const used = Number(current); const maximum = Number(limit); const percentage = maximum > 0 ? Math.min(100, Math.round((used / maximum) * 100)) : 0; return <Card><CardContent className="p-4 sm:p-4"><div className="flex items-start justify-between gap-3"><span className="grid size-8 place-items-center rounded-md bg-primary-soft text-primary"><Icon className="size-4" aria-hidden="true" /></span><span className="text-[0.625rem] font-semibold text-muted-foreground">{percentage}%</span></div><p className="mt-3 text-xs font-semibold">{label}</p><p className="mt-1 text-[0.6875rem] text-muted-foreground">{bytes ? formatBytes(used) : formatNumber(used)} of {bytes ? formatBytes(maximum) : formatNumber(maximum)}</p><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-muted"><div className={cn('h-full rounded-full', percentage >= 90 ? 'bg-danger' : percentage >= 70 ? 'bg-warning' : 'bg-primary')} style={{ width: `${percentage}%` }} /></div></CardContent></Card>; }
function LoadingState() { return <div className="grid gap-4 xl:grid-cols-2"><Card className="h-96 animate-pulse" /><Card className="h-96 animate-pulse" /></div>; }
function ErrorState({ message }: { message: string }) { return <Card><CardContent className="flex items-center gap-3 p-5 text-sm text-danger"><MessageSquare className="size-5 shrink-0" aria-hidden="true" />{message}</CardContent></Card>; }
function formatLabel(value: string) { return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function formatNumber(value: number | string) { return Number(value).toLocaleString(); }
function formatBytes(value: number) { if (value <= 0) return '0 B'; const units = ['B', 'KB', 'MB', 'GB', 'TB']; const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1); return `${(value / (1024 ** index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`; }
function featureNames(entitlements: TenantEntitlements) { if (Array.isArray(entitlements.features)) return entitlements.features; return Object.entries(entitlements.features || {}).filter(([, enabled]) => Boolean(enabled)).map(([name]) => name); }
