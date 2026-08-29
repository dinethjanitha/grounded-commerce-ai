'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, LoaderCircle, Save, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getAssistantBehavior, updateAssistantBehavior, type AssistantBehaviorPolicy } from '@/lib/tenant/client';

const surfaces = [['greeting', 'Greeting'], ['social', 'Social conversation'], ['clarification', 'Clarification'], ['no_evidence', 'No verified information'], ['handoff', 'Human handoff']] as const;
const options = [['agent', 'Agent-led'], ['template', 'Safe template'], ['disabled', 'Disabled']] as const;

export function AssistantBehaviorSettings({ canManage }: { canManage: boolean }) {
  const query = useQuery({ queryKey: ['assistant-behavior'], queryFn: getAssistantBehavior });
  if (query.isLoading) return <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading behavior policy...</div>;
  if (query.isError || !query.data) return <p role="alert" className="text-xs text-danger">{getApiErrorMessage(query.error, 'Assistant behavior is unavailable.')}</p>;
  return <BehaviorForm key={`${query.data.mode}:${query.data.custom_instructions}`} initial={query.data} canManage={canManage} />;
}

function BehaviorForm({ initial, canManage }: { initial: AssistantBehaviorPolicy; canManage: boolean }) {
  const client = useQueryClient(); const [value, setValue] = useState(initial);
  const mutation = useMutation({ mutationFn: updateAssistantBehavior, onSuccess: () => client.invalidateQueries({ queryKey: ['assistant-behavior'] }) });
  const set = <K extends keyof AssistantBehaviorPolicy>(key: K, next: AssistantBehaviorPolicy[K]) => setValue({ ...value, [key]: next });
  return <details className="rounded-lg border bg-surface"><summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold"><Bot className="size-4" />Conversation behavior</summary><div className="grid gap-4 border-t p-4"><div className="rounded-md border border-primary/20 bg-primary-soft/30 p-3 text-xs text-muted-foreground"><div className="flex items-center gap-2 font-semibold text-foreground"><ShieldCheck className="size-4 text-primary" />Platform safety remains active</div><p className="mt-1">These controls change conversation style. They cannot bypass published evidence, citations, authorization, privacy, or handoff rules.</p></div><label className="grid gap-1.5 text-xs font-medium">Conversation mode<select value={value.mode} disabled={!canManage} onChange={e => set('mode', e.target.value as AssistantBehaviorPolicy['mode'])} className="h-9 rounded-md border bg-surface px-2 text-sm"><option value="hybrid">Hybrid (recommended)</option><option value="agent_led">Agent-led conversation</option></select></label><div className="grid gap-3 sm:grid-cols-2">{surfaces.map(([key, label]) => <label key={key} className="grid gap-1.5 text-xs font-medium">{label}<select value={value[key]} disabled={!canManage} onChange={e => set(key, e.target.value as AssistantBehaviorPolicy[typeof key])} className="h-9 rounded-md border bg-surface px-2 text-sm">{options.map(([option, optionLabel]) => <option key={option} value={option}>{optionLabel}</option>)}</select></label>)}</div><label className="grid gap-1.5 text-xs font-medium">Custom behavior instructions<textarea value={value.custom_instructions} disabled={!canManage} maxLength={2000} rows={4} placeholder="Example: Keep replies warm and ask one concise follow-up question." onChange={e => set('custom_instructions', e.target.value)} className="rounded-md border bg-surface px-3 py-2 text-sm" /></label>{canManage && <div className="flex justify-end"><Button size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate(value)}>{mutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}Save behavior</Button></div>}{mutation.isError && <p role="alert" className="text-xs text-danger">{getApiErrorMessage(mutation.error, 'Assistant behavior could not be saved.')}</p>}</div></details>;
}
