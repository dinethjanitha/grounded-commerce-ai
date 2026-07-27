'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Check, KeyRound, LoaderCircle, LockKeyhole, MonitorSmartphone, ShieldCheck, ShieldOff, Smartphone, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { changePassword, confirmMfa, disableMfa, getSecurityEvents, getSecurityProfile, getSessions, logoutAllSessions, revokeSession, setupMfa, type MfaSetup } from '@/lib/account/client';
import { getApiErrorMessage } from '@/lib/auth/client';
import { changePasswordFormSchema, disableMfaFormSchema, type ChangePasswordFormValues, type DisableMfaFormValues } from '@/lib/auth/schemas';
import { cn } from '@/lib/utils';

type SecurityTab = 'overview' | 'sessions' | 'activity';

export function SecurityCenter() {
  const [tab, setTab] = useState<SecurityTab>('overview');
  const profileQuery = useQuery({ queryKey: ['security-profile'], queryFn: getSecurityProfile });
  const sessionsQuery = useQuery({ queryKey: ['account-sessions'], queryFn: getSessions });
  const eventsQuery = useQuery({ queryKey: ['security-events'], queryFn: getSecurityEvents });

  return (
    <div>
      <div className="mb-4 inline-flex rounded-md border bg-surface p-1" role="tablist" aria-label="Security views">
        {([['overview', 'Overview'], ['sessions', `Sessions${sessionsQuery.data ? ` (${sessionsQuery.data.filter((session) => !session.revoked_at).length})` : ''}`], ['activity', 'Activity']] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={cn('h-8 rounded-sm px-3 text-xs font-semibold transition-colors', tab === value ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground')}>{label}</button>)}
      </div>

      {profileQuery.isError && <ErrorPanel message={getApiErrorMessage(profileQuery.error, 'Security settings could not be loaded.')} />}
      {tab === 'overview' && <Overview profile={profileQuery.data} loading={profileQuery.isLoading} />}
      {tab === 'sessions' && <SessionsPanel sessions={sessionsQuery.data} loading={sessionsQuery.isLoading} error={sessionsQuery.error} />}
      {tab === 'activity' && <ActivityPanel events={eventsQuery.data} loading={eventsQuery.isLoading} error={eventsQuery.error} />}
    </div>
  );
}

function Overview({ profile, loading }: { profile?: Awaited<ReturnType<typeof getSecurityProfile>>; loading: boolean }) {
  if (loading) return <div className="grid gap-4 lg:grid-cols-2"><Card className="h-64 animate-pulse" /><Card className="h-64 animate-pulse" /></div>;
  if (!profile) return null;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatusCard icon={profile.email_verified ? Check : X} label="Email ownership" value={profile.email_verified ? 'Verified' : 'Action required'} healthy={profile.email_verified} />
        <StatusCard icon={ShieldCheck} label="Multi-factor authentication" value={profile.mfa_enabled ? 'Enabled' : 'Not enabled'} healthy={profile.mfa_enabled} />
        <StatusCard icon={LockKeyhole} label="Failed login attempts" value={String(profile.failed_login_attempts)} healthy={profile.failed_login_attempts === 0} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2"><PasswordPanel changedAt={profile.password_changed_at} /><MfaPanel enabled={profile.mfa_enabled} /></div>
    </div>
  );
}

function StatusCard({ icon: Icon, label, value, healthy }: { icon: typeof Check; label: string; value: string; healthy: boolean }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className={cn('grid size-9 place-items-center rounded-md', healthy ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}><Icon className="size-4.5" aria-hidden="true" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-sm font-semibold">{value}</p></div></CardContent></Card>;
}

function PasswordPanel({ changedAt }: { changedAt: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ChangePasswordFormValues>({ resolver: zodResolver(changePasswordFormSchema), defaultValues: { current_password: '', new_password: '', confirm_password: '' } });
  const mutation = useMutation({ mutationFn: changePassword, onSuccess() { window.location.assign('/login'); }, onError(value) { setError(getApiErrorMessage(value, 'Password change failed.')); } });
  return <Card><CardHeader><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-md bg-primary-soft text-primary"><KeyRound className="size-4.5" aria-hidden="true" /></span><div><CardTitle>Change password</CardTitle><CardDescription>{changedAt ? `Last changed ${formatDistanceToNow(new Date(changedAt), { addSuffix: true })}` : 'No previous change recorded'}</CardDescription></div></div></CardHeader><CardContent><form className="space-y-3" noValidate onSubmit={form.handleSubmit((values) => { setError(null); mutation.mutate(values); })}><PasswordInput id="current_password" label="Current password" error={form.formState.errors.current_password?.message} registration={form.register('current_password')} autoComplete="current-password" /><PasswordInput id="new_password" label="New password" error={form.formState.errors.new_password?.message} registration={form.register('new_password')} /><PasswordInput id="confirm_password" label="Confirm new password" error={form.formState.errors.confirm_password?.message} registration={form.register('confirm_password')} />{error && <ErrorMessage message={error} />}<Button size="sm" type="submit" disabled={mutation.isPending}>{mutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Update password</Button></form></CardContent></Card>;
}

function MfaPanel({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState('');
  const [showDisable, setShowDisable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disableForm = useForm<DisableMfaFormValues>({ resolver: zodResolver(disableMfaFormSchema), defaultValues: { password: '', code: '' } });
  const setupMutation = useMutation({ mutationFn: setupMfa, onSuccess(value) { setSetup(value); setError(null); }, onError(value) { setError(getApiErrorMessage(value, 'MFA setup could not be started.')); } });
  const confirmMutation = useMutation({ mutationFn: () => confirmMfa(code), onSuccess() { window.location.assign('/login'); }, onError(value) { setError(getApiErrorMessage(value, 'The authentication code is invalid.')); } });
  const disableMutation = useMutation({ mutationFn: disableMfa, onSuccess() { window.location.assign('/login'); }, onError(value) { setError(getApiErrorMessage(value, 'MFA could not be disabled.')); } });

  return <Card><CardHeader><div className="flex items-start justify-between gap-3"><div className="flex items-center gap-3"><span className={cn('grid size-9 place-items-center rounded-md', enabled ? 'bg-success-soft text-success' : 'bg-primary-soft text-primary')}>{enabled ? <ShieldCheck className="size-4.5" aria-hidden="true" /> : <Smartphone className="size-4.5" aria-hidden="true" />}</span><div><CardTitle>Authenticator app</CardTitle><CardDescription>{enabled ? 'MFA protects every password sign-in' : 'Add a second factor to your account'}</CardDescription></div></div><Badge variant={enabled ? 'success' : 'neutral'}>{enabled ? 'Enabled' : 'Off'}</Badge></div></CardHeader><CardContent>{enabled ? <div>{!showDisable ? <><p className="text-xs leading-5 text-muted-foreground">Disabling MFA requires your current password and a valid authenticator code. All sessions will be revoked.</p><Button size="sm" variant="destructive" className="mt-4" onClick={() => setShowDisable(true)}><ShieldOff className="size-4" aria-hidden="true" /> Disable MFA</Button></> : <form className="space-y-3" onSubmit={disableForm.handleSubmit((values) => { setError(null); disableMutation.mutate(values); })}><PasswordInput id="disable_password" label="Current password" error={disableForm.formState.errors.password?.message} registration={disableForm.register('password')} autoComplete="current-password" /><div className="space-y-2"><Label htmlFor="disable_code">Authenticator code</Label><Input id="disable_code" inputMode="numeric" maxLength={6} {...disableForm.register('code')} />{disableForm.formState.errors.code && <p className="text-xs text-danger">{disableForm.formState.errors.code.message}</p>}</div>{error && <ErrorMessage message={error} />}<div className="flex gap-2"><Button size="sm" variant="destructive" type="submit" disabled={disableMutation.isPending}>Confirm disable</Button><Button size="sm" variant="ghost" type="button" onClick={() => setShowDisable(false)}>Cancel</Button></div></form>}</div> : setup ? <div className="grid gap-4 sm:grid-cols-[8rem_1fr]"><div className="rounded-md bg-white p-2"><QRCodeSVG value={setup.otpauth_url} size={112} level="M" /></div><div><p className="text-xs leading-5 text-muted-foreground">Scan this code, then enter the current 6-digit code to confirm.</p><code className="mt-2 block break-all rounded-md bg-surface-subtle p-2 text-[0.625rem] text-foreground">{setup.secret}</code><div className="mt-3 flex gap-2"><Input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="000000" className="max-w-32 font-mono" /><Button size="sm" onClick={() => confirmMutation.mutate()} disabled={code.length !== 6 || confirmMutation.isPending}>Confirm</Button></div>{error && <div className="mt-3"><ErrorMessage message={error} /></div>}</div></div> : <><p className="text-xs leading-5 text-muted-foreground">Use Google Authenticator, Microsoft Authenticator, 1Password, or another TOTP app.</p>{error && <div className="mt-3"><ErrorMessage message={error} /></div>}<Button size="sm" className="mt-4" onClick={() => setupMutation.mutate()} disabled={setupMutation.isPending}>{setupMutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Set up MFA</Button></>}</CardContent></Card>;
}

function SessionsPanel({ sessions, loading, error }: { sessions?: Awaited<ReturnType<typeof getSessions>>; loading: boolean; error: unknown }) {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [renderedAt] = useState(() => Date.now());
  const revokeMutation = useMutation({ mutationFn: revokeSession, onSuccess(result) { if (result.current_session_revoked) { window.location.assign('/login?reason=session-revoked'); return; } queryClient.invalidateQueries({ queryKey: ['account-sessions'] }); }, onError(value) { setActionError(getApiErrorMessage(value, 'The session could not be revoked.')); } });
  const allMutation = useMutation({ mutationFn: logoutAllSessions, onSuccess() { window.location.assign('/login'); }, onError(value) { setActionError(getApiErrorMessage(value, 'Sessions could not be revoked.')); } });
  if (loading) return <Card className="h-64 animate-pulse" />;
  if (error) return <ErrorPanel message={getApiErrorMessage(error, 'Sessions could not be loaded.')} />;
  return <Card><CardHeader className="flex-row items-start justify-between"><div><CardTitle>Signed-in devices</CardTitle><CardDescription>Review and revoke refresh sessions associated with your account.</CardDescription></div><Button size="sm" variant="outline" onClick={() => allMutation.mutate()} disabled={allMutation.isPending}>Sign out everywhere</Button></CardHeader><CardContent>{actionError && <div className="mb-4"><ErrorMessage message={actionError} /></div>}<ul className="divide-y">{sessions?.map((session) => { const active = !session.revoked_at && new Date(session.expires_at).getTime() > renderedAt; return <li key={session.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground"><MonitorSmartphone className="size-4.5" aria-hidden="true" /></span><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="truncate text-xs font-semibold">{session.device_name || parseDevice(session.user_agent)}</p>{session.is_current && <Badge>Current</Badge>}<Badge variant={active ? 'success' : 'neutral'}>{active ? 'Active' : 'Ended'}</Badge></div><p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">{session.ip_address || 'Unknown IP'} · {session.last_used_at ? `Used ${formatDistanceToNow(new Date(session.last_used_at), { addSuffix: true })}` : `Created ${formatDistanceToNow(new Date(session.created_at), { addSuffix: true })}`}</p></div>{active && <Button size="sm" variant="ghost" onClick={() => revokeMutation.mutate(session.id)} disabled={revokeMutation.isPending}>{session.is_current ? 'Sign out' : 'Revoke'}</Button>}</li>; })}{!sessions?.length && <li className="py-8 text-center text-xs text-muted-foreground">No sessions were found.</li>}</ul></CardContent></Card>;
}

function ActivityPanel({ events, loading, error }: { events?: Awaited<ReturnType<typeof getSecurityEvents>>; loading: boolean; error: unknown }) {
  if (loading) return <Card className="h-64 animate-pulse" />;
  if (error) return <ErrorPanel message={getApiErrorMessage(error, 'Security activity could not be loaded.')} />;
  return <Card><CardHeader><CardTitle>Security activity</CardTitle><CardDescription>Authentication and account-protection events recorded for your user.</CardDescription></CardHeader><CardContent><ol className="divide-y">{events?.map((event) => <li key={event.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"><span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', event.success ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>{event.success ? <Check className="size-3.5" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}</span><div className="min-w-0 flex-1"><p className="text-xs font-semibold">{formatEventName(event.event_type)}</p><p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">{event.ip_address || 'Unknown IP'} · {event.user_agent || 'Unknown device'}</p></div><time className="shrink-0 text-[0.625rem] text-muted-foreground">{formatDistanceToNow(new Date(event.created_at), { addSuffix: true })}</time></li>)}{!events?.length && <li className="py-8 text-center text-xs text-muted-foreground">No security activity was found.</li>}</ol></CardContent></Card>;
}

function PasswordInput({ id, label, error, registration, autoComplete = 'new-password' }: { id: string; label: string; error?: string; registration: UseFormRegisterReturn; autoComplete?: string }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete={autoComplete} aria-invalid={Boolean(error)} {...registration} />{error && <p className="text-xs text-danger">{error}</p>}</div>;
}

function ErrorMessage({ message }: { message: string }) { return <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{message}</p>; }
function ErrorPanel({ message }: { message: string }) { return <Card><CardContent className="p-5"><ErrorMessage message={message} /></CardContent></Card>; }
function parseDevice(userAgent: string | null) { if (!userAgent) return 'Unknown device'; if (/mobile|android|iphone/i.test(userAgent)) return 'Mobile browser'; if (/windows/i.test(userAgent)) return 'Windows browser'; if (/macintosh|mac os/i.test(userAgent)) return 'Mac browser'; return 'Web browser'; }
function formatEventName(value: string) { return value.split('.').map((part) => part.charAt(0).toUpperCase() + part.slice(1).replaceAll('_', ' ')).join(' · '); }
