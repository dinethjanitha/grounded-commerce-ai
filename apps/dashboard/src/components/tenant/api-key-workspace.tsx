'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Check, Clock3, Copy, KeyRound, LoaderCircle, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { createTenantApiKey, getTenantApiKeys, revokeTenantApiKey, type ApiKeyPermission, type CreatedTenantApiKey, type TenantApiKey } from '@/lib/tenant/client';
import { apiKeyFormSchema, type ApiKeyFormValues } from '@/lib/tenant/schemas';
import { cn } from '@/lib/utils';

const permissions: Array<{ value: ApiKeyPermission; label: string; description: string }> = [
  { value: 'chat:read', label: 'Read conversations', description: 'Retrieve conversation and message data.' },
  { value: 'chat:write', label: 'Write conversations', description: 'Create messages and chatbot interactions.' },
  { value: 'config:read', label: 'Read configuration', description: 'Read public workspace and bot configuration.' },
];
const selectClassName = 'h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/25';

export function ApiKeyWorkspace() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<CreatedTenantApiKey | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<TenantApiKey | null>(null);
  const keysQuery = useQuery({ queryKey: ['tenant-api-keys'], queryFn: getTenantApiKeys });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tenant-api-keys'] });
  const revokeMutation = useMutation({ mutationFn: revokeTenantApiKey, onSuccess() { toast.success('API key revoked.'); setRevokeTarget(null); refresh(); }, onError(error) { toast.error(getApiErrorMessage(error, 'API key could not be revoked.')); } });

  if (keysQuery.isLoading) return <div className="grid gap-4 lg:grid-cols-3"><Card className="h-28 animate-pulse" /><Card className="h-28 animate-pulse" /><Card className="h-28 animate-pulse" /></div>;
  if (keysQuery.isError) return <Card><CardContent className="p-5 text-sm text-danger">{getApiErrorMessage(keysQuery.error, 'API keys could not be loaded.')}</CardContent></Card>;

  const keys = keysQuery.data || [];
  const now = keysQuery.dataUpdatedAt;
  const active = keys.filter((key) => keyStatus(key, now) === 'active').length;
  const used = keys.filter((key) => key.last_used_at).length;
  const expiring = keys.filter((key) => { const days = (new Date(key.expires_at).getTime() - now) / 86_400_000; return keyStatus(key, now) === 'active' && days <= 30; }).length;

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3"><Summary icon={KeyRound} label="Active keys" value={String(active)} /><Summary icon={Activity} label="Used keys" value={String(used)} healthy /><Summary icon={Clock3} label="Expiring in 30 days" value={String(expiring)} warning={expiring > 0} /></div>
    <Card>
      <CardHeader className="flex-row items-start justify-between border-b"><div><CardTitle>Workspace API keys</CardTitle><CardDescription>Scoped credentials for server-side integrations and automation.</CardDescription></div><Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="size-4" aria-hidden="true" />Create key</Button></CardHeader>
      <CardContent className="p-0"><div className="overflow-x-auto"><table className="w-full min-w-[52rem] text-left"><thead className="bg-surface-subtle text-[0.625rem] uppercase text-muted-foreground"><tr><th className="px-4 py-3 font-semibold">Key</th><th className="px-4 py-3 font-semibold">Permissions</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">Last used</th><th className="px-4 py-3 font-semibold">Expires</th><th className="px-4 py-3 text-right font-semibold">Actions</th></tr></thead><tbody className="divide-y">{keys.map((key) => { const status = keyStatus(key, now); return <tr key={key.id} className="text-xs"><td className="px-4 py-3"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-md bg-primary-soft text-primary"><KeyRound className="size-4" /></span><div><p className="font-semibold">{key.name}</p><code className="mt-1 block text-[0.625rem] text-muted-foreground">{key.key_prefix}_********</code></div></div></td><td className="px-4 py-3"><div className="flex max-w-xs flex-wrap gap-1">{key.permissions.map((permission) => <Badge key={permission} variant="neutral" className="px-2 py-1 text-[0.625rem]">{permission}</Badge>)}</div></td><td className="px-4 py-3"><Badge variant={status === 'active' ? 'success' : status === 'expired' ? 'warning' : 'neutral'}>{status.replace(/^./, (letter) => letter.toUpperCase())}</Badge></td><td className="px-4 py-3 text-muted-foreground">{key.last_used_at ? new Date(key.last_used_at).toLocaleString() : 'Never'}</td><td className="px-4 py-3 text-muted-foreground">{new Date(key.expires_at).toLocaleDateString()}</td><td className="px-4 py-3 text-right">{status === 'active' && <Button size="icon-sm" variant="ghost" aria-label={`Revoke ${key.name}`} title="Revoke key" onClick={() => setRevokeTarget(key)}><Trash2 className="size-4" /></Button>}</td></tr>; })}</tbody></table>{keys.length === 0 && <div className="py-12 text-center"><KeyRound className="mx-auto size-7 text-muted-foreground" /><p className="mt-3 text-sm font-semibold">No API keys</p><p className="mt-1 text-xs text-muted-foreground">Create a scoped key for your first server integration.</p></div>}</div></CardContent>
    </Card>
    {createOpen && <CreateKeyDialog onClose={() => setCreateOpen(false)} onCreated={(key) => { setCreateOpen(false); setCreatedKey(key); refresh(); }} />}
    {createdKey && <SecretDialog createdKey={createdKey} onClose={() => setCreatedKey(null)} />}
    {revokeTarget && <ConfirmRevoke target={revokeTarget} pending={revokeMutation.isPending} onClose={() => setRevokeTarget(null)} onConfirm={() => revokeMutation.mutate(revokeTarget.id)} />}
  </div>;
}

function CreateKeyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (key: CreatedTenantApiKey) => void }) {
  const form = useForm<ApiKeyFormValues>({ resolver: zodResolver(apiKeyFormSchema), defaultValues: { name: '', permissions: ['chat:write', 'config:read'], expires_in_days: 90 } });
  const mutation = useMutation({ mutationFn: createTenantApiKey, onSuccess(key) { toast.success('API key created.'); onCreated(key); }, onError(error) { toast.error(getApiErrorMessage(error, 'API key could not be created.')); } });
  return <Modal title="Create API key" description="Grant only the permissions required by this integration." onClose={onClose}><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><Field label="Key name" htmlFor="key_name" error={form.formState.errors.name?.message}><Input id="key_name" placeholder="Production chatbot" {...form.register('name')} /></Field><fieldset className="space-y-2"><legend className="text-sm font-medium">Permissions</legend>{permissions.map((permission) => <label key={permission.value} className="flex cursor-pointer items-start gap-3 rounded-md border bg-surface-subtle p-3"><input type="checkbox" value={permission.value} className="mt-0.5 size-4 accent-primary" {...form.register('permissions')} /><span><span className="block text-xs font-semibold">{permission.label}</span><span className="mt-1 block text-[0.6875rem] leading-4 text-muted-foreground">{permission.description}</span></span></label>)}{form.formState.errors.permissions && <p className="text-xs text-danger">{form.formState.errors.permissions.message}</p>}</fieldset><Field label="Expiration" htmlFor="key_expiry" error={form.formState.errors.expires_in_days?.message}><select id="key_expiry" className={selectClassName} {...form.register('expires_in_days', { valueAsNumber: true })}><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">1 year</option></select></Field><div className="flex justify-end gap-2 border-t pt-4"><Button size="sm" type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button size="sm" type="submit" disabled={mutation.isPending}>{mutation.isPending && <LoaderCircle className="size-4 animate-spin" />}Create key</Button></div></form></Modal>;
}

function SecretDialog({ createdKey, onClose }: { createdKey: CreatedTenantApiKey; onClose: () => void }) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  async function copyKey() { try { await navigator.clipboard.writeText(createdKey.api_key); setCopied(true); toast.success('API key copied.'); } catch { toast.error('Clipboard access is unavailable. Select the key manually.'); } }
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="secret-title"><div className="w-full max-w-xl rounded-lg border bg-surface shadow-2xl"><div className="border-b p-5"><span className="grid size-10 place-items-center rounded-md bg-warning-soft text-warning"><ShieldCheck className="size-5" /></span><h2 id="secret-title" className="mt-4 text-base font-semibold">Store this API key now</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">This secret is shown once and cannot be recovered after this dialog closes.</p></div><div className="space-y-4 p-5"><div className="flex items-start gap-2 rounded-md border bg-surface-subtle p-3"><code className="min-w-0 flex-1 break-all text-xs leading-5">{createdKey.api_key}</code><Button size="icon-sm" variant="outline" aria-label="Copy API key" title="Copy API key" onClick={copyKey}>{copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}</Button></div><div><p className="text-xs font-semibold">{createdKey.name}</p><p className="mt-1 text-[0.6875rem] text-muted-foreground">Expires {new Date(createdKey.expires_at).toLocaleDateString()} · {createdKey.permissions.join(', ')}</p></div><label className="flex cursor-pointer items-start gap-3 rounded-md border border-warning/25 bg-warning-soft p-3 text-xs leading-5"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} className="mt-0.5 size-4 accent-primary" /><span>I stored this key in a secure secrets manager.</span></label><div className="flex justify-end"><Button size="sm" disabled={!acknowledged} onClick={onClose}>Done</Button></div></div></div></div>;
}

function ConfirmRevoke({ target, pending, onClose, onConfirm }: { target: TenantApiKey; pending: boolean; onClose: () => void; onConfirm: () => void }) { return <Modal title="Revoke API key?" description={`${target.name} will stop working immediately. This action cannot be undone.`} onClose={onClose}><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button><Button size="sm" variant="destructive" disabled={pending} onClick={onConfirm}>{pending && <LoaderCircle className="size-4 animate-spin" />}Revoke key</Button></div></Modal>; }
function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: React.ReactNode }) { return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="key-modal-title"><div className="w-full max-w-lg rounded-lg border bg-surface shadow-2xl"><div className="flex items-start justify-between gap-3 border-b p-5"><div><h2 id="key-modal-title" className="text-base font-semibold">{title}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p></div><Button size="icon-sm" variant="ghost" aria-label="Close dialog" onClick={onClose}><X className="size-4" /></Button></div><div className="p-5">{children}</div></div></div>; }
function Summary({ icon: Icon, label, value, healthy, warning }: { icon: typeof KeyRound; label: string; value: string; healthy?: boolean; warning?: boolean }) { return <Card><CardContent className="flex items-center gap-3 p-4"><span className={cn('grid size-9 place-items-center rounded-md', healthy ? 'bg-success-soft text-success' : warning ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary')}><Icon className="size-4.5" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-lg font-semibold">{value}</p></div></CardContent></Card>; }
function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) { return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{error && <p className="text-xs text-danger">{error}</p>}</div>; }
function keyStatus(key: TenantApiKey, now: number) { if (!key.is_active || key.revoked_at) return 'revoked'; if (new Date(key.expires_at).getTime() <= now) return 'expired'; return 'active'; }
