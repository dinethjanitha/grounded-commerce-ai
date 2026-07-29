'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ChevronRight, Copy, KeyRound, LoaderCircle, MailPlus, PauseCircle,
  PlayCircle, RefreshCw, Search, ShieldCheck, UserRoundCog, UsersRound, X,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import {
  getPlatformAdministrators, invitePlatformAdministrator, platformLogout,
  resendPlatformAdministratorInvitation, resetPlatformAdministratorMfa,
  revokePlatformAdministratorInvitation, updatePlatformAdministrator,
  type PlatformAdministrator, type PlatformAdministratorInvitation, type PlatformAdministratorRole,
} from '@/lib/platform/client';
import {
  platformAdministratorInvitationSchema, type PlatformAdministratorInvitationValues,
} from '@/lib/platform/schemas';
import type { PlatformProfile } from '@/lib/platform/types';

const selectClassName = 'h-8 rounded-md border border-border-strong bg-surface px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/25';
type Action =
  | { kind: 'role'; admin: PlatformAdministrator; role: PlatformAdministratorRole }
  | { kind: 'status'; admin: PlatformAdministrator; active: boolean }
  | { kind: 'mfa'; admin: PlatformAdministrator }
  | { kind: 'revoke'; invitation: PlatformAdministratorInvitation };

export function PlatformAdministratorDirectory({ profile }: { profile: PlatformProfile }) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [resultLink, setResultLink] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['platform-administrators', page, search], queryFn: () => getPlatformAdministrators(page, search) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['platform-administrators'] });
  const administrators = query.data?.administrators || [];

  const resend = useMutation({
    mutationFn: (id: string) => resendPlatformAdministratorInvitation(id),
    async onSuccess(invitation) {
      setResultLink(invitation.activation_token ? `${window.location.origin}/platform/activate?token=${encodeURIComponent(invitation.activation_token)}` : null);
      toast.success('Invitation resent.');
      await refresh();
    },
    onError(error) { toast.error(getApiErrorMessage(error, 'Invitation could not be resent.')); },
  });

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      <Summary icon={UsersRound} label="Staff accounts" value={String(query.data?.total || 0)} />
      <Summary icon={ShieldCheck} label="Active on page" value={String(administrators.filter((admin) => admin.is_active).length)} healthy />
      <Summary icon={MailPlus} label="Pending invitations" value={String(query.data?.invitations.length || 0)} warning={Boolean(query.data?.invitations.length)} />
    </div>

    {resultLink && <div className="flex items-center gap-2 rounded-md border border-warning/30 bg-warning-soft p-3"><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-warning">Development enrollment link</p><p className="mt-1 truncate font-mono text-[0.6875rem] text-muted-foreground">{resultLink}</p></div><Button size="icon-sm" variant="outline" title="Copy enrollment link" aria-label="Copy enrollment link" onClick={async () => { await navigator.clipboard.writeText(resultLink); toast.success('Enrollment link copied.'); }}><Copy className="size-4" /></Button><Button size="icon-sm" variant="ghost" aria-label="Dismiss enrollment link" onClick={() => setResultLink(null)}><X className="size-4" /></Button></div>}

    <Card>
      <CardHeader className="border-b sm:flex-row sm:items-center sm:justify-between"><div><CardTitle>Platform staff</CardTitle><CardDescription>Manage access to the platform control plane.</CardDescription></div><Button size="sm" onClick={() => setInviteOpen(true)}><MailPlus className="size-4" /> Invite staff member</Button></CardHeader>
      <CardContent className="p-0">
        <form className="flex gap-2 border-b p-4" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}><div className="relative max-w-lg flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search platform staff" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search name or email" className="h-9 pl-9" /></div><Button size="sm" variant="outline" type="submit">Search</Button></form>
        {query.isLoading ? <div className="h-72 animate-pulse bg-surface-muted/40" /> : query.isError ? <ErrorBox error={query.error} /> : <>
          <div className="overflow-x-auto"><table className="w-full min-w-[58rem] text-left"><thead className="bg-surface-subtle text-[0.625rem] uppercase text-muted-foreground"><tr><th className="px-4 py-3 font-semibold">Administrator</th><th className="px-4 py-3 font-semibold">Role</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">Last sign-in</th><th className="px-4 py-3 text-right font-semibold">Security</th></tr></thead><tbody className="divide-y">{administrators.map((admin) => <AdministratorRow key={admin.id} admin={admin} currentId={profile.admin.id} onAction={setAction} />)}</tbody></table>{!administrators.length && <Empty label="No platform staff found" />}</div>
          <Pager page={page} total={query.data?.total || 0} limit={query.data?.limit || 20} onPage={setPage} />
        </>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>Pending invitations</CardTitle><CardDescription>Single-use enrollment links awaiting activation.</CardDescription></CardHeader>
      <CardContent className="p-0">{query.data?.invitations.length ? <div className="overflow-x-auto"><table className="w-full min-w-[48rem] text-left"><thead className="bg-surface-subtle text-[0.625rem] uppercase text-muted-foreground"><tr><th className="px-4 py-3 font-semibold">Recipient</th><th className="px-4 py-3 font-semibold">Role</th><th className="px-4 py-3 font-semibold">Expires</th><th className="px-4 py-3 text-right font-semibold">Actions</th></tr></thead><tbody className="divide-y">{query.data.invitations.map((invitation) => <tr key={invitation.id} className="text-xs"><td className="px-4 py-3"><p className="font-semibold">{invitation.full_name}</p><p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{invitation.email}</p></td><td className="px-4 py-3"><RoleBadge role={invitation.role} /></td><td className="px-4 py-3 text-muted-foreground">{new Date(invitation.expires_at).toLocaleString()}</td><td className="px-4 py-3"><div className="flex justify-end gap-1"><Button size="icon-sm" variant="ghost" title="Resend invitation" aria-label={`Resend invitation to ${invitation.email}`} disabled={resend.isPending} onClick={() => resend.mutate(invitation.id)}><RefreshCw className="size-4" /></Button><Button size="icon-sm" variant="ghost" title="Revoke invitation" aria-label={`Revoke invitation for ${invitation.email}`} onClick={() => setAction({ kind: 'revoke', invitation })}><X className="size-4" /></Button></div></td></tr>)}</tbody></table></div> : <Empty label="No pending invitations" />}</CardContent>
    </Card>

    {inviteOpen && <InvitationDialog onClose={() => setInviteOpen(false)} onCreated={async (invitation) => { setInviteOpen(false); setResultLink(invitation.activation_token ? `${window.location.origin}/platform/activate?token=${encodeURIComponent(invitation.activation_token)}` : null); await refresh(); }} />}
    {action && <AdministratorActionDialog action={action} currentId={profile.admin.id} onClose={() => setAction(null)} onCompleted={async (link) => { setAction(null); if (link) setResultLink(link); await refresh(); }} />}
  </div>;
}

function AdministratorRow({ admin, currentId, onAction }: { admin: PlatformAdministrator; currentId: string; onAction: (action: Action) => void }) {
  const self = admin.id === currentId;
  return <tr className="text-xs"><td className="px-4 py-3"><p className="font-semibold">{admin.full_name}{self && <span className="ml-2 text-[0.625rem] text-muted-foreground">You</span>}</p><p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{admin.email}</p></td><td className="px-4 py-3"><select aria-label={`Role for ${admin.email}`} className={selectClassName} value={admin.role} disabled={self} onChange={(event) => onAction({ kind: 'role', admin, role: event.target.value as PlatformAdministratorRole })}><option value="superadmin">Superadmin</option><option value="admin">Admin</option><option value="support">Support</option></select></td><td className="px-4 py-3"><div className="flex items-center gap-2"><Badge variant={admin.is_active ? (admin.mfa_reset_required ? 'warning' : 'success') : 'danger'}>{admin.is_active ? (admin.mfa_reset_required ? 'MFA recovery' : 'Active') : 'Inactive'}</Badge></div></td><td className="px-4 py-3 text-muted-foreground">{admin.last_login_at ? new Date(admin.last_login_at).toLocaleString() : 'Never'}</td><td className="px-4 py-3"><div className="flex justify-end gap-1"><Button size="icon-sm" variant="ghost" title="Reset MFA" aria-label={`Reset MFA for ${admin.email}`} disabled={!admin.is_active} onClick={() => onAction({ kind: 'mfa', admin })}><KeyRound className="size-4" /></Button><Button size="icon-sm" variant="ghost" title={admin.is_active ? 'Deactivate account' : 'Reactivate account'} aria-label={`${admin.is_active ? 'Deactivate' : 'Reactivate'} ${admin.email}`} disabled={self} onClick={() => onAction({ kind: 'status', admin, active: !admin.is_active })}>{admin.is_active ? <PauseCircle className="size-4" /> : <PlayCircle className="size-4" />}</Button></div></td></tr>;
}

function InvitationDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (invitation: PlatformAdministratorInvitation) => Promise<void> }) {
  const form = useForm<PlatformAdministratorInvitationValues>({ resolver: zodResolver(platformAdministratorInvitationSchema), defaultValues: { email: '', full_name: '', role: 'admin' } });
  const mutation = useMutation({ mutationFn: invitePlatformAdministrator, async onSuccess(invitation) { toast.success('Platform staff invitation created.'); await onCreated(invitation); }, onError(error) { toast.error(getApiErrorMessage(error, 'Invitation could not be created.')); } });
  return <Modal title="Invite platform staff" description="The recipient must set a password and enroll an authenticator before sign-in." onClose={onClose}><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><Field label="Full name" htmlFor="platform_invite_name" error={form.formState.errors.full_name?.message}><Input id="platform_invite_name" autoComplete="name" {...form.register('full_name')} /></Field><Field label="Email" htmlFor="platform_invite_email" error={form.formState.errors.email?.message}><Input id="platform_invite_email" type="email" autoComplete="email" {...form.register('email')} /></Field><Field label="Platform role" htmlFor="platform_invite_role" error={form.formState.errors.role?.message}><select id="platform_invite_role" className="h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-sm outline-none" {...form.register('role')}><option value="superadmin">Superadmin</option><option value="admin">Admin</option><option value="support">Support</option></select></Field><DialogActions pending={mutation.isPending} onClose={onClose} submitLabel="Send invitation" /></form></Modal>;
}

function AdministratorActionDialog({ action, currentId, onClose, onCompleted }: { action: Action; currentId: string; onClose: () => void; onCompleted: (link?: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const subject = action.kind === 'revoke' ? action.invitation.email : action.admin.email;
  const title = action.kind === 'role' ? `Change role to ${action.role}` : action.kind === 'status' ? (action.active ? 'Reactivate platform account' : 'Deactivate platform account') : action.kind === 'mfa' ? 'Reset authenticator access' : 'Revoke invitation';
  const mutation = useMutation({
    mutationFn: async () => {
      const values = { reason: reason.trim() };
      if (action.kind === 'role') return updatePlatformAdministrator(action.admin.id, { role: action.role }, values);
      if (action.kind === 'status') return updatePlatformAdministrator(action.admin.id, { is_active: action.active }, values);
      if (action.kind === 'revoke') return revokePlatformAdministratorInvitation(action.invitation.id, values);
      return resetPlatformAdministratorMfa(action.admin.id, values);
    },
    async onSuccess(result) {
      toast.success(action.kind === 'mfa' ? 'MFA recovery started and active sessions revoked.' : 'Platform access updated.');
      const token = action.kind === 'mfa' && 'recovery_token' in result ? result.recovery_token : undefined;
      const link = token ? `${window.location.origin}/platform/recover-mfa?token=${encodeURIComponent(String(token))}` : undefined;
      if (action.kind === 'mfa' && action.admin.id === currentId) {
        await platformLogout().catch(() => undefined);
        window.location.assign(link || '/platform/login');
        return;
      }
      await onCompleted(link);
    },
    onError(error) { toast.error(getApiErrorMessage(error, 'Platform access could not be updated.')); },
  });
  return <Modal title={title} description={`${subject}. This security-sensitive action is audited and requires a reason.`} onClose={onClose}><div className="space-y-4"><Field label="Administrative reason" htmlFor="platform_admin_reason"><textarea id="platform_admin_reason" rows={4} value={reason} onChange={(event) => setReason(event.target.value)} className="w-full resize-y rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/25" /></Field><DialogActions pending={mutation.isPending} disabled={reason.trim().length < 3} onClose={onClose} onSubmit={() => mutation.mutate()} submitLabel="Confirm change" destructive={action.kind === 'status' && !action.active || action.kind === 'revoke'} /></div></Modal>;
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: React.ReactNode }) { return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="platform-admin-dialog-title"><div className="w-full max-w-lg rounded-lg border bg-surface shadow-2xl"><div className="flex items-start justify-between gap-3 border-b p-5"><div><h2 id="platform-admin-dialog-title" className="text-base font-semibold">{title}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p></div><Button size="icon-sm" variant="ghost" aria-label="Close dialog" onClick={onClose}><X className="size-4" /></Button></div><div className="p-5">{children}</div></div></div>; }
function DialogActions({ pending, disabled, onClose, onSubmit, submitLabel, destructive }: { pending: boolean; disabled?: boolean; onClose: () => void; onSubmit?: () => void; submitLabel: string; destructive?: boolean }) { return <div className="flex justify-end gap-2 border-t pt-4"><Button size="sm" type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button size="sm" type={onSubmit ? 'button' : 'submit'} variant={destructive ? 'destructive' : 'default'} disabled={pending || disabled} onClick={onSubmit}>{pending && <LoaderCircle className="size-4 animate-spin" />}{submitLabel}</Button></div>; }
function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) { return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{error && <p className="text-xs text-danger">{error}</p>}</div>; }
function RoleBadge({ role }: { role: PlatformAdministratorRole }) { return <Badge variant={role === 'superadmin' ? 'default' : role === 'admin' ? 'success' : 'neutral'} className="capitalize">{role}</Badge>; }
function Summary({ icon: Icon, label, value, healthy, warning }: { icon: typeof UsersRound; label: string; value: string; healthy?: boolean; warning?: boolean }) { return <Card><CardContent className="flex items-center gap-3 p-4"><span className={`grid size-9 place-items-center rounded-md ${healthy ? 'bg-success-soft text-success' : warning ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary'}`}><Icon className="size-4.5" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-lg font-semibold">{value}</p></div></CardContent></Card>; }
function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (page: number) => void }) { return <div className="flex items-center justify-between border-t px-4 py-3"><p className="text-[0.6875rem] text-muted-foreground">Page {page} · {total} staff accounts</p><div className="flex gap-1"><Button size="icon-sm" variant="outline" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="icon-sm" variant="outline" aria-label="Next page" disabled={page * limit >= total} onClick={() => onPage(page + 1)}><ChevronRight className="size-4" /></Button></div></div>; }
function ErrorBox({ error }: { error: unknown }) { return <div role="alert" className="m-4 rounded-md border border-danger/25 bg-danger-soft p-4 text-xs text-danger">{getApiErrorMessage(error, 'Platform staff could not be loaded.')}</div>; }
function Empty({ label }: { label: string }) { return <div className="py-10 text-center"><UserRoundCog className="mx-auto size-6 text-muted-foreground" /><p className="mt-3 text-xs font-semibold">{label}</p></div>; }
