'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Check, LoaderCircle, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getConversationQueues, getHandoffPolicy, updateHandoffPolicy, type ConversationQueue } from '@/lib/tenant/client';
import type { HandoffPolicy } from '@ai-saas/shared';

const triggerOptions: Array<{ value: HandoffPolicy['enabled_triggers'][number]; label: string; description: string }> = [
  { value: 'explicit_request', label: 'Customer requests a person', description: 'A customer explicitly asks to speak with the team.' },
  { value: 'low_confidence', label: 'Repeated uncertainty', description: 'The assistant repeatedly cannot answer with confidence.' },
  { value: 'no_evidence', label: 'No verified evidence', description: 'Published knowledge does not support the requested answer.' },
  { value: 'retrieval_failure', label: 'Knowledge search failure', description: 'Retrieval fails repeatedly while handling a request.' },
  { value: 'generation_failure', label: 'Answer generation failure', description: 'A safe answer cannot be produced after retries.' },
  { value: 'complaint', label: 'Complaint signal', description: 'A complaint or escalation signal is detected.' },
  { value: 'sensitive_action', label: 'Sensitive action', description: 'A request involves account, payment, privacy, or destructive actions.' },
  { value: 'manual', label: 'Staff request', description: 'A staff member requests a handoff from an operational workflow.' },
];

const sensitiveCategories: Array<{ value: HandoffPolicy['sensitive_action_categories'][number]; label: string }> = [
  { value: 'refunds', label: 'Refunds' },
  { value: 'payment_disputes', label: 'Payment disputes' },
  { value: 'account_changes', label: 'Account changes' },
  { value: 'privacy_legal', label: 'Privacy and legal requests' },
  { value: 'destructive_actions', label: 'Destructive actions' },
  { value: 'policy_exceptions', label: 'Policy exceptions' },
];

const channelOptions = [['web', 'Web'], ['whatsapp', 'WhatsApp'], ['playground', 'Playground']] as const;
const languageOptions = [['en', 'English'], ['si', 'Sinhala'], ['si-Latn', 'Sinhala (Latin)'], ['ta', 'Tamil'], ['ta-Latn', 'Tamil (Latin)']] as const;

function fieldClass() { return 'mt-1 h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70'; }
function textAreaClass() { return 'mt-1 min-h-20 w-full resize-y rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70'; }

export function HandoffPolicyWorkspace({ canManage }: { canManage: boolean }) {
  const policyQuery = useQuery({ queryKey: ['handoff-policy'], queryFn: getHandoffPolicy });
  const queueQuery = useQuery({ queryKey: ['conversation-queues'], queryFn: getConversationQueues });
  if (policyQuery.isLoading) return <Card><CardContent className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Loading handoff policy</CardContent></Card>;
  if (policyQuery.isError || !policyQuery.data) return <Card><CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 text-center text-sm text-danger"><AlertTriangle className="size-5" /><p>{getApiErrorMessage(policyQuery.error, 'Handoff policy could not be loaded.')}</p><Button size="sm" variant="outline" onClick={() => policyQuery.refetch()}><RefreshCw className="size-3.5" /> Retry</Button></CardContent></Card>;
  if (queueQuery.isError) return <Card><CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 text-center text-sm text-danger"><AlertTriangle className="size-5" /><p>{getApiErrorMessage(queueQuery.error, 'Queues could not be loaded.')}</p><Button size="sm" variant="outline" onClick={() => queueQuery.refetch()}><RefreshCw className="size-3.5" /> Retry</Button></CardContent></Card>;
  return <PolicyForm key={`${policyQuery.data.version}`} initial={policyQuery.data} queues={queueQuery.data || []} canManage={canManage} />;
}

function PolicyForm({ initial, queues, canManage }: { initial: HandoffPolicy; queues: ConversationQueue[]; canManage: boolean }) {
  const [value, setValue] = useState<HandoffPolicy>(initial);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: updateHandoffPolicy,
    onSuccess: (policy) => { client.setQueryData(['handoff-policy'], policy); setValue(policy); toast.success('Handoff policy saved.'); },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Handoff policy could not be saved.')),
  });
  const queueById = useMemo(() => new Map(queues.map((queue) => [queue.id, queue])), [queues]);
  const languages = useMemo(() => Array.from(new Set([...languageOptions.map(([code]) => code), ...Object.keys(value.language_queue_overrides)])), [value.language_queue_overrides]);
  const set = <K extends keyof HandoffPolicy>(key: K, next: HandoffPolicy[K]) => setValue((current) => ({ ...current, [key]: next }));
  const setOverride = (key: 'channel_queue_overrides' | 'language_queue_overrides', name: string, queueId: string) => set(key, { ...value[key], ...(queueId ? { [name]: queueId } : Object.fromEntries(Object.entries(value[key]).filter(([entry]) => entry !== name))) });
  const selectedQueueName = (id: string | null) => id ? (queueById.get(id)?.name || 'Unavailable queue') : 'No default queue';

  return <div className="space-y-4">
    {!canManage && <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft p-3 text-xs text-warning"><ShieldCheck className="mt-0.5 size-4 shrink-0" /><p>You can review this policy, but only an owner or administrator can change tenant handoff behavior.</p></div>}
    <Card>
      <CardHeader><CardTitle>Handoff triggers</CardTitle><CardDescription>Choose which signals may place a conversation into the support queue.</CardDescription></CardHeader>
      <CardContent className="grid gap-2 md:grid-cols-2">
        {triggerOptions.map((trigger) => <label key={trigger.value} className="flex gap-3 rounded-md border p-3 text-sm has-[:checked]:border-primary/60 has-[:checked]:bg-primary/5"><input aria-label={trigger.label} type="checkbox" className="mt-0.5 size-4 accent-primary" disabled={!canManage} checked={value.enabled_triggers.includes(trigger.value)} onChange={(event) => set('enabled_triggers', event.target.checked ? [...new Set([...value.enabled_triggers, trigger.value])] : value.enabled_triggers.filter((item) => item !== trigger.value))} /><span><span className="font-medium">{trigger.label}</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{trigger.description}</span></span></label>)}
      </CardContent>
    </Card>

    <Card><CardHeader><CardTitle>Thresholds and escalation</CardTitle><CardDescription>Keep automatic escalation bounded and predictable.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <NumberField label="Confidence threshold" hint="0.50 to 0.99" value={value.confidence_threshold} min={0.5} max={0.99} step={0.01} disabled={!canManage} onChange={(next) => set('confidence_threshold', next)} />
      <NumberField label="Repeated low-confidence turns" value={value.repeated_low_confidence_threshold} min={2} max={10} disabled={!canManage} onChange={(next) => set('repeated_low_confidence_threshold', next)} />
      <NumberField label="No-evidence turns" value={value.no_evidence_threshold} min={2} max={10} disabled={!canManage} onChange={(next) => set('no_evidence_threshold', next)} />
      <NumberField label="Retrieval failures" value={value.retrieval_failure_threshold} min={2} max={10} disabled={!canManage} onChange={(next) => set('retrieval_failure_threshold', next)} />
      <NumberField label="Generation failures" value={value.generation_failure_threshold} min={2} max={10} disabled={!canManage} onChange={(next) => set('generation_failure_threshold', next)} />
      <label className="text-xs font-medium">Complaint escalation<select className={fieldClass()} value={value.complaint_escalation} disabled={!canManage} onChange={(event) => set('complaint_escalation', event.target.value as HandoffPolicy['complaint_escalation'])}><option value="disabled">Disabled</option><option value="after_signal">After complaint signal</option><option value="immediate">Immediate</option></select></label>
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Sensitive actions</CardTitle><CardDescription>These categories can be routed to a person when the sensitive-action trigger is enabled.</CardDescription></CardHeader><CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{sensitiveCategories.map((category) => <label key={category.value} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" disabled={!canManage} checked={value.sensitive_action_categories.includes(category.value)} onChange={(event) => set('sensitive_action_categories', event.target.checked ? [...new Set([...value.sensitive_action_categories, category.value])] : value.sensitive_action_categories.filter((item) => item !== category.value))} />{category.label}</label>)}</CardContent></Card>

    <Card><CardHeader><CardTitle>Queue routing</CardTitle><CardDescription>Set a fallback queue or route particular channels and languages to a dedicated queue.</CardDescription></CardHeader><CardContent className="space-y-5">
      <QueueSelect label="Default queue" value={value.default_queue_id || ''} queues={queues} disabled={!canManage} onChange={(next) => set('default_queue_id', next || null)} />
      <div className="grid gap-4 md:grid-cols-3">{channelOptions.map(([code, label]) => <QueueSelect key={code} label={`${label} queue`} value={value.channel_queue_overrides[code] || ''} queues={queues} disabled={!canManage} onChange={(next) => setOverride('channel_queue_overrides', code, next)} />)}</div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{languages.map((code) => <QueueSelect key={code} label={`${code} language queue`} value={value.language_queue_overrides[code] || ''} queues={queues} disabled={!canManage} onChange={(next) => setOverride('language_queue_overrides', code, next)} />)}</div>
      <p className="text-xs text-muted-foreground">Queue selectors use tenant-scoped queue names. An override is used only when that queue supports the conversation channel and language.</p>
      {value.default_queue_id && !queueById.has(value.default_queue_id) && <p className="text-xs text-warning">The saved default queue ({selectedQueueName(value.default_queue_id)}) is not available in the active queue list.</p>}
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Customer wording</CardTitle><CardDescription>Keep these messages short and accurate. Do not promise an exact wait time.</CardDescription></CardHeader><CardContent className="grid gap-4 md:grid-cols-3"><TextAreaField label="Agent available" value={value.customer_wording.available} disabled={!canManage} onChange={(next) => set('customer_wording', { ...value.customer_wording, available: next })} /><TextAreaField label="No agent available" value={value.customer_wording.unavailable} disabled={!canManage} onChange={(next) => set('customer_wording', { ...value.customer_wording, unavailable: next })} /><TextAreaField label="No queue configured" value={value.customer_wording.no_queue} disabled={!canManage} onChange={(next) => set('customer_wording', { ...value.customer_wording, no_queue: next })} /></CardContent></Card>

    <Card><CardHeader><CardTitle>Cancellation and cooldowns</CardTitle><CardDescription>Control repeated requests and whether customers can cancel a queued handoff.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-3"><label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="size-4 accent-primary" disabled={!canManage} checked={value.cancellation_enabled} onChange={(event) => set('cancellation_enabled', event.target.checked)} />Allow customers to cancel a queued handoff</label><NumberField label="Cooldown (seconds)" value={value.cooldown_seconds} min={0} max={86400} disabled={!canManage} onChange={(next) => set('cooldown_seconds', next)} /><NumberField label="Repeat suppression (seconds)" value={value.repeat_suppression_seconds} min={0} max={86400} disabled={!canManage} onChange={(next) => set('repeat_suppression_seconds', next)} /></CardContent></Card>

    {canManage && <div className="flex items-center justify-end gap-3"><span className="text-xs text-muted-foreground">Changes apply to new handoff evaluations.</span><Button disabled={mutation.isPending} onClick={() => mutation.mutate(value)}>{mutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />} Save policy</Button></div>}
    {!canManage && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Check className="size-4 text-success" /> Policy values are displayed read-only for your role.</div>}
  </div>;
}

function NumberField({ label, hint, value, min, max, step = 1, disabled, onChange }: { label: string; hint?: string; value: number; min: number; max: number; step?: number; disabled: boolean; onChange: (value: number) => void }) { return <label className="text-xs font-medium">{label}{hint && <span className="ml-1 font-normal text-muted-foreground">({hint})</span>}<Input className="mt-1" type="number" value={value} min={min} max={max} step={step} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} /></label>; }
function TextAreaField({ label, value, disabled, onChange }: { label: string; value: string; disabled: boolean; onChange: (value: string) => void }) { return <label className="text-xs font-medium">{label}<textarea className={textAreaClass()} maxLength={300} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></label>; }
function QueueSelect({ label, value, queues, disabled, onChange }: { label: string; value: string; queues: ConversationQueue[]; disabled: boolean; onChange: (value: string) => void }) { return <label className="text-xs font-medium">{label}<select className={fieldClass()} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}><option value="">No override</option>{queues.filter((queue) => queue.is_active).map((queue) => <option key={queue.id} value={queue.id}>{queue.name}</option>)}</select></label>; }
