'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Link2, Plus, Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { createWhatsAppConnection, disconnectWhatsAppConnection, getWhatsAppConnections } from '@/lib/tenant/client';

export function WhatsAppConnectionsWorkspace({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['whatsapp-connections'], queryFn: getWhatsAppConnections });
  const [form, setForm] = useState({ business_account_id: '', phone_number_id: '', access_token: '', display_phone_number: '', verified_name: '' });
  const [open, setOpen] = useState(false);
  const create = useMutation({ mutationFn: () => createWhatsAppConnection({ ...form, display_phone_number: form.display_phone_number || null, verified_name: form.verified_name || null }), onSuccess: () => { setForm({ business_account_id: '', phone_number_id: '', access_token: '', display_phone_number: '', verified_name: '' }); setOpen(false); qc.invalidateQueries({ queryKey: ['whatsapp-connections'] }); } });
  const disconnect = useMutation({ mutationFn: disconnectWhatsAppConnection, onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp-connections'] }) });
  return <div className="space-y-4">
    {canManage && <div className="flex justify-end"><Button size="sm" onClick={() => setOpen((v) => !v)}><Plus className="size-4" /> Add WhatsApp number</Button></div>}
    {open && <Card><CardHeader><CardTitle>Connect Meta WhatsApp Cloud API</CardTitle><CardDescription>Credentials are encrypted and never shown again.</CardDescription></CardHeader><CardContent><form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      {([['business_account_id','Business account ID'],['phone_number_id','Phone number ID'],['display_phone_number','Display number'],['verified_name','Verified name'],['access_token','Permanent access token']] as const).map(([key,label]) => <label key={key} className="space-y-1 text-xs font-medium"><span>{label}</span><Input required={key === 'business_account_id' || key === 'phone_number_id' || key === 'access_token'} type={key === 'access_token' ? 'password' : 'text'} value={form[key]} onChange={(e) => setForm((v) => ({ ...v, [key]: e.target.value }))} /></label>)}
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={create.isPending}><Link2 className="size-4" /> {create.isPending ? 'Connecting...' : 'Connect number'}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
      {create.error && <p className="text-sm text-destructive sm:col-span-2">{(create.error as Error).message}</p>}
    </form></CardContent></Card>}
    <Card><CardHeader><CardTitle>Connected numbers</CardTitle><CardDescription>Incoming webhooks route by phone number ID and stay isolated to this company.</CardDescription></CardHeader><CardContent>{query.isLoading ? <p className="text-sm text-muted-foreground">Loading connections...</p> : query.data?.length ? <div className="divide-y">{query.data.map((connection) => <div key={connection.id} className="flex items-center justify-between gap-4 py-3"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-full bg-success-soft text-success"><CheckCircle2 className="size-4" /></span><div><p className="text-sm font-semibold">{connection.verified_name || connection.display_phone_number || 'WhatsApp number'}</p><p className="text-xs text-muted-foreground">Phone ID {connection.phone_number_id} · {connection.business_account_id}</p></div></div><div className="flex items-center gap-2"><Badge variant={connection.status === 'active' ? 'success' : 'outline'}>{connection.status}</Badge>{connection.status === 'active' && <Button variant="ghost" size="icon-sm" aria-label="Disconnect WhatsApp number" onClick={() => disconnect.mutate(connection.id)}><Unplug className="size-4" /></Button>}</div></div>)}</div> : <p className="text-sm text-muted-foreground">No WhatsApp numbers connected yet.</p>}</CardContent></Card>
  </div>;
}
