'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, CircleAlert, Save, UserRound, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getAgentProfiles, getMyAgentProfile, heartbeatMyAgent, updateAgentProfile, updateAgentPresence, updateMyAgentPresence, type AgentOperationalProfile, type AgentPresence, type TenantRole } from '@/lib/tenant/client';

const presenceOptions: AgentPresence[] = ['available', 'busy', 'away', 'offline'];
const badgeVariant = (presence: AgentOperationalProfile['effective_presence']) => presence === 'available' ? 'success' : presence === 'unavailable' ? 'warning' : 'neutral';

export function AgentOperationsWorkspace({ currentUserId, currentRole }: { currentUserId: string; currentRole: TenantRole }) {
  const queryClient = useQueryClient();
  const canManage = currentRole === 'owner' || currentRole === 'admin';
  const mine = useQuery({ queryKey: ['agent-me'], queryFn: getMyAgentProfile, retry: false });
  const agents = useQuery({ queryKey: ['agent-profiles'], queryFn: () => getAgentProfiles(), enabled: canManage, retry: false });
  const presenceMutation = useMutation({ mutationFn: (presence: AgentPresence) => updateMyAgentPresence(presence), onSuccess: (profile) => { queryClient.setQueryData(['agent-me'], profile); queryClient.invalidateQueries({ queryKey: ['agent-profiles'] }); toast.success('Presence updated.'); }, onError: (e) => toast.error(getApiErrorMessage(e, 'Presence could not be updated.')) });
  const heartbeatMutation = useMutation({ mutationFn: heartbeatMyAgent, onSuccess: (profile) => queryClient.setQueryData(['agent-me'], profile), onError: () => toast.error('Heartbeat service is unavailable.') });
  // Keep the heartbeat interval stable for the current profile.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!mine.data) return; const timer = window.setInterval(() => heartbeatMutation.mutate(), 45_000); return () => window.clearInterval(timer); }, [mine.data]);
  const profile = mine.data;
  return <div className="space-y-4">
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4 text-primary" />Agent operations</CardTitle></CardHeader><CardContent>
      {mine.isLoading ? <div className="h-20 animate-pulse bg-surface-muted/40" /> : mine.isError ? <div role="alert" className="flex items-center gap-2 rounded-md border border-warning/30 bg-warning-soft p-3 text-xs"><CircleAlert className="size-4" />This account is not configured as an operational agent.</div> : profile ? <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"><div><p className="text-sm font-semibold">Your routing presence</p><div className="mt-2 flex flex-wrap items-center gap-2"><Badge variant={badgeVariant(profile.effective_presence)}>{profile.effective_presence}</Badge><span className="text-xs text-muted-foreground">Configured: {profile.configured_presence} · {profile.active_conversations}/{profile.max_concurrent_conversations} conversations</span>{!profile.heartbeat_fresh && <span className="text-xs text-warning">Heartbeat stale</span>}</div></div><div className="flex items-end gap-2"><label className="text-xs font-medium">Set presence<select aria-label="Set your presence" className="mt-1 h-9 rounded-md border border-border-strong bg-surface px-2 text-xs" value={profile.configured_presence} onChange={(e) => presenceMutation.mutate(e.target.value as AgentPresence)}>{presenceOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label><Button size="sm" variant="outline" onClick={() => heartbeatMutation.mutate()} disabled={heartbeatMutation.isPending}><WifiOff className="size-4" />Heartbeat</Button></div></div> : null}
    </CardContent></Card>
    {canManage && <Card><CardHeader><CardTitle>Agent profiles</CardTitle></CardHeader><CardContent className="p-0">{agents.isLoading ? <div className="h-40 animate-pulse bg-surface-muted/40" /> : agents.isError ? <div role="alert" className="p-4 text-xs text-danger">{getApiErrorMessage(agents.error, 'Agent profiles could not be loaded.')}</div> : !agents.data?.agents.length ? <div className="p-8 text-center text-xs text-muted-foreground"><UserRound className="mx-auto mb-2 size-5" />No agent-capable members found.</div> : <div className="divide-y">{agents.data.agents.map((agent) => <AgentRow key={agent.user_id} agent={agent} currentUserId={currentUserId} onSaved={() => queryClient.invalidateQueries({ queryKey: ['agent-profiles'] })} />)}</div>}</CardContent></Card>}
  </div>;
}

function AgentRow({ agent, currentUserId, onSaved }: { agent: AgentOperationalProfile; currentUserId: string; onSaved: () => void }) {
  const [capacity, setCapacity] = useState(String(agent.max_concurrent_conversations));
  const [enabled, setEnabled] = useState(agent.assignment_enabled);
  const mutation = useMutation({ mutationFn: () => updateAgentProfile(agent.user_id, { max_concurrent_conversations: Number(capacity), assignment_enabled: enabled }), onSuccess: () => { toast.success('Agent profile saved.'); onSaved(); }, onError: (e) => toast.error(getApiErrorMessage(e, 'Agent profile could not be saved.')) });
  const presenceMutation = useMutation({ mutationFn: (presence: AgentPresence) => updateAgentPresence(agent.user_id, presence), onSuccess: onSaved, onError: (e) => toast.error(getApiErrorMessage(e, 'Presence could not be updated.')) });
  return <div className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between"><div className="min-w-0"><p className="truncate text-sm font-semibold">{agent.full_name}</p><p className="truncate text-xs text-muted-foreground">{agent.email} · {agent.role}</p><div className="mt-2 flex flex-wrap gap-2"><Badge variant={badgeVariant(agent.effective_presence)}>{agent.effective_presence}</Badge><span className="text-xs text-muted-foreground">{agent.active_conversations}/{agent.max_concurrent_conversations} active</span><span className="text-xs text-muted-foreground">{agent.supported_languages.join(', ')}</span></div></div><div className="flex flex-wrap items-end gap-2"><label className="text-xs">Presence<select aria-label={`Presence for ${agent.full_name}`} className="mt-1 h-8 rounded-md border border-border-strong bg-surface px-2 text-xs" value={agent.configured_presence} onChange={(e) => presenceMutation.mutate(e.target.value as AgentPresence)}>{presenceOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label><label className="text-xs">Capacity<Input aria-label={`Capacity for ${agent.full_name}`} className="mt-1 h-8 w-20 text-xs" type="number" min={1} max={100} value={capacity} onChange={(e) => setCapacity(e.target.value)} /></label><label className="flex h-8 items-center gap-1 text-xs"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Auto assign</label><Button size="icon-sm" variant="outline" aria-label={`Save ${agent.full_name}`} disabled={mutation.isPending || agent.user_id === currentUserId && false} onClick={() => mutation.mutate()}><Save className="size-4" /></Button></div></div>;
}
