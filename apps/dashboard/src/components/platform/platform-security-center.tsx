'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Check, KeyRound, LoaderCircle, LockKeyhole, MonitorSmartphone, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import {
  changePlatformPassword, getPlatformSecurityEvents, getPlatformSecurityProfile, getPlatformSessions,
  logoutAllPlatformSessions, revokePlatformSession,
} from '@/lib/platform/client';
import { platformChangePasswordSchema, type PlatformChangePasswordValues } from '@/lib/platform/schemas';
import { cn } from '@/lib/utils';

type SecurityTab = 'overview' | 'sessions' | 'activity';

export function PlatformSecurityCenter() {
  const [tab, setTab] = useState<SecurityTab>('overview');
  const profileQuery = useQuery({ queryKey: ['platform-security-profile'], queryFn: getPlatformSecurityProfile });
  const sessionsQuery = useQuery({ queryKey: ['platform-sessions'], queryFn: getPlatformSessions });
  const eventsQuery = useQuery({ queryKey: ['platform-security-events'], queryFn: getPlatformSecurityEvents });

  return <div><div className="mb-4 inline-flex rounded-md border bg-surface p-1" role="tablist" aria-label="Platform security views">{([['overview', 'Overview'], ['sessions', `Sessions${sessionsQuery.data ? ` (${sessionsQuery.data.filter((session) => !session.revoked_at).length})` : ''}`], ['activity', 'Activity']] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={cn('h-8 rounded-sm px-3 text-xs font-semibold transition-colors', tab === value ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground')}>{label}</button>)}</div>{profileQuery.isError && <ErrorPanel message={getApiErrorMessage(profileQuery.error, 'Platform security settings could not be loaded.')} />}{tab === 'overview' && <Overview profile={profileQuery.data} loading={profileQuery.isLoading} />}{tab === 'sessions' && <SessionsPanel sessions={sessionsQuery.data} loading={sessionsQuery.isLoading} error={sessionsQuery.error} />}{tab === 'activity' && <ActivityPanel events={eventsQuery.data} loading={eventsQuery.isLoading} error={eventsQuery.error} />}</div>;
}

function Overview({ profile, loading }: { profile?: Awaited<ReturnType<typeof getPlatformSecurityProfile>>; loading: boolean }) {
  const [renderedAt] = useState(() => Date.now());
  if (loading) return <div className="grid gap-4 lg:grid-cols-2"><Card className="h-64 animate-pulse" /><Card className="h-64 animate-pulse" /></div>;
  if (!profile) return null;
  const locked = Boolean(profile.locked_until && new Date(profile.locked_until).getTime() > renderedAt);
  return <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-3"><StatusCard icon={ShieldCheck} label="Multi-factor authentication" value={profile.mfa_reset_required ? 'Recovery required' : 'Enforced'} healthy={!profile.mfa_reset_required} /><StatusCard icon={locked ? TriangleAlert : LockKeyhole} label="Account lockout" value={locked ? `Until ${new Date(profile.locked_until!).toLocaleString()}` : 'Not locked'} healthy={!locked} /><StatusCard icon={LockKeyhole} label="Failed login attempts" value={String(profile.failed_login_attempts)} healthy={profile.failed_login_attempts === 0} /></div><PasswordPanel changedAt={profile.password_changed_at} /></div>;
}

function StatusCard({ icon: Icon, label, value, healthy }: { icon: typeof Check; label: string; value: string; healthy: boolean }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className={cn('grid size-9 place-items-center rounded-md', healthy ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}><Icon className="size-4.5" aria-hidden="true" /></span><div className="min-w-0"><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-sm font-semibold">{value}</p></div></CardContent></Card>;
}

function PasswordPanel({ changedAt }: { changedAt: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<PlatformChangePasswordValues>({ resolver: zodResolver(platformChangePasswordSchema), defaultValues: { current_password: '', new_password: '', confirm_password: '' } });
  const mutation = useMutation({ mutationFn: changePlatformPassword, onSuccess() { window.location.assign('/platform/login?reason=password-changed'); }, onError(value) { setError(getApiErrorMessage(value, 'Password change failed.')); } });
  return <Card><CardHeader><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-md bg-primary-soft text-primary"><KeyRound className="size-4.5" aria-hidden="true" /></span><div><CardTitle>Change password</CardTitle><CardDescription>{changedAt ? `Last changed ${formatDistanceToNow(new Date(changedAt), { addSuffix: true })}` : 'No previous change recorded'}</CardDescription></div></div></CardHeader><CardContent><form className="grid gap-3 lg:grid-cols-3" noValidate onSubmit={form.handleSubmit((values) => { setError(null); mutation.mutate(values); })}><PasswordInput id="platform_current_password" label="Current password" error={form.formState.errors.current_password?.message} registration={form.register('current_password')} autoComplete="current-password" /><PasswordInput id="platform_new_security_password" label="New password" error={form.formState.errors.new_password?.message} registration={form.register('new_password')} /><PasswordInput id="platform_confirm_security_password" label="Confirm new password" error={form.formState.errors.confirm_password?.message} registration={form.register('confirm_password')} />{error && <div className="lg:col-span-3"><ErrorMessage message={error} /></div>}<div className="lg:col-span-3"><Button size="sm" type="submit" disabled={mutation.isPending}>{mutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Update password</Button></div></form></CardContent></Card>;
}

function SessionsPanel({ sessions, loading, error }: { sessions?: Awaited<ReturnType<typeof getPlatformSessions>>; loading: boolean; error: unknown }) {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [renderedAt] = useState(() => Date.now());
  const revokeMutation = useMutation({ mutationFn: revokePlatformSession, onSuccess(result) { if (result.current_session_revoked) { window.location.assign('/platform/login?reason=session-revoked'); return; } queryClient.invalidateQueries({ queryKey: ['platform-sessions'] }); }, onError(value) { setActionError(getApiErrorMessage(value, 'The session could not be revoked.')); } });
  const allMutation = useMutation({ mutationFn: logoutAllPlatformSessions, onSuccess() { window.location.assign('/platform/login?reason=logout-all'); }, onError(value) { setActionError(getApiErrorMessage(value, 'Sessions could not be revoked.')); } });
  if (loading) return <Card className="h-64 animate-pulse" />;
  if (error) return <ErrorPanel message={getApiErrorMessage(error, 'Sessions could not be loaded.')} />;
  return <Card><CardHeader className="flex-row items-start justify-between gap-3"><div><CardTitle>Signed-in devices</CardTitle><CardDescription>Review and revoke platform administrator sessions.</CardDescription></div><Button size="sm" variant="outline" onClick={() => allMutation.mutate()} disabled={allMutation.isPending}>Sign out everywhere</Button></CardHeader><CardContent>{actionError && <div className="mb-4"><ErrorMessage message={actionError} /></div>}<ul className="divide-y">{sessions?.map((session) => { const active = !session.revoked_at && new Date(session.expires_at).getTime() > renderedAt; return <li key={session.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground"><MonitorSmartphone className="size-4.5" aria-hidden="true" /></span><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="truncate text-xs font-semibold">{session.device_name || parseDevice(session.user_agent)}</p>{session.is_current && <Badge>Current</Badge>}<Badge variant={active ? 'success' : 'neutral'}>{active ? 'Active' : 'Ended'}</Badge></div><p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">{session.ip_address || 'Unknown IP'} / {session.last_used_at ? `Used ${formatDistanceToNow(new Date(session.last_used_at), { addSuffix: true })}` : `Created ${formatDistanceToNow(new Date(session.created_at), { addSuffix: true })}`}</p></div>{active && <Button size="sm" variant="ghost" onClick={() => revokeMutation.mutate(session.id)} disabled={revokeMutation.isPending}>{session.is_current ? 'Sign out' : 'Revoke'}</Button>}</li>; })}{!sessions?.length && <li className="py-8 text-center text-xs text-muted-foreground">No sessions were found.</li>}</ul></CardContent></Card>;
}

function ActivityPanel({ events, loading, error }: { events?: Awaited<ReturnType<typeof getPlatformSecurityEvents>>; loading: boolean; error: unknown }) {
  if (loading) return <Card className="h-64 animate-pulse" />;
  if (error) return <ErrorPanel message={getApiErrorMessage(error, 'Security activity could not be loaded.')} />;
  return <Card><CardHeader><CardTitle>Security activity</CardTitle><CardDescription>Authentication and account-protection events for your platform identity.</CardDescription></CardHeader><CardContent><ol className="divide-y">{events?.map((event) => <li key={event.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"><span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', event.success ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>{event.success ? <Check className="size-3.5" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}</span><div className="min-w-0 flex-1"><p className="text-xs font-semibold">{formatEventName(event.event_type)}</p><p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">{event.ip_address || 'Unknown IP'} / {event.user_agent || 'Unknown device'}</p></div><time className="shrink-0 text-[0.625rem] text-muted-foreground">{formatDistanceToNow(new Date(event.created_at), { addSuffix: true })}</time></li>)}{!events?.length && <li className="py-8 text-center text-xs text-muted-foreground">No security activity was found.</li>}</ol></CardContent></Card>;
}

function PasswordInput({ id, label, error, registration, autoComplete = 'new-password' }: { id: string; label: string; error?: string; registration: UseFormRegisterReturn; autoComplete?: string }) { return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete={autoComplete} aria-invalid={Boolean(error)} {...registration} />{error && <p className="text-xs text-danger">{error}</p>}</div>; }
function ErrorMessage({ message }: { message: string }) { return <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{message}</p>; }
function ErrorPanel({ message }: { message: string }) { return <Card><CardContent className="p-5"><ErrorMessage message={message} /></CardContent></Card>; }
function parseDevice(userAgent: string | null) { if (!userAgent) return 'Unknown device'; if (/mobile|android|iphone/i.test(userAgent)) return 'Mobile browser'; if (/windows/i.test(userAgent)) return 'Windows browser'; if (/macintosh|mac os/i.test(userAgent)) return 'Mac browser'; return 'Web browser'; }
function formatEventName(value: string) { return value.split('.').map((part) => part.charAt(0).toUpperCase() + part.slice(1).replaceAll('_', ' ')).join(' / '); }
