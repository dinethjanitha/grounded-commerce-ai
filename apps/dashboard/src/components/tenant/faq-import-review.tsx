'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CircleX, FileQuestion, LoaderCircle, RefreshCw, Save, Search, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CollapsibleKnowledgeSection } from '@/components/tenant/collapsible-knowledge-section';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/auth/client';
import {
  cancelFaqImport, confirmFaqImport, correctFaqPair, decideFaqPair, getFaqImport, getFaqImports, updateFaqMapping,
  publishFaqImport, type BulkPublishResult, type FaqField, type FaqImportPair, type FaqPairStatus,
} from '@/lib/tenant/client';
import { cn } from '@/lib/utils';

const fields: FaqField[] = ['question', 'answer', 'category', 'tags'];
const selectClass = 'h-8 w-full rounded-md border border-border-strong bg-surface px-2 text-xs text-foreground outline-none focus:border-primary';
type Flag = 'duplicate' | 'conflict';

export function FaqImportReview({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState<FaqPairStatus>();
  const [flag, setFlag] = useState<Flag>();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const imports = useQuery({ queryKey: ['faq-imports'], queryFn: getFaqImports, refetchInterval: (query) => query.state.data?.imports.some((item) => ['queued', 'processing'].includes(item.job_status)) ? 2000 : false });
  const activeId = selectedId || imports.data?.imports.find((item) => item.id)?.id || null;
  const filters = { status, flag, search: search || undefined, page };
  const detail = useQuery({ queryKey: ['faq-import', activeId, filters], queryFn: () => getFaqImport(activeId!, filters), enabled: Boolean(activeId) });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['faq-imports'] });
    queryClient.invalidateQueries({ queryKey: ['faq-import'] });
    queryClient.invalidateQueries({ queryKey: ['knowledge-items'] });
    queryClient.invalidateQueries({ queryKey: ['knowledge-index-status'] });
  };
  const confirm = useMutation({
    mutationFn: async (publish: boolean) => {
      await confirmFaqImport(activeId!);
      return publish ? publishFaqImport(activeId!) : null;
    },
    onSuccess(result) {
      if (result) showPublishResult(result);
      else toast.success('FAQ drafts created.');
      refresh();
    },
    onError(error) { toast.error(getApiErrorMessage(error, 'FAQ import could not be confirmed.')); },
  });
  const publish = useMutation({
    mutationFn: () => publishFaqImport(activeId!),
    onSuccess(result) { showPublishResult(result); refresh(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Approved FAQs could not be published.')); },
  });
  const cancel = useMutation({ mutationFn: () => cancelFaqImport(activeId!), onSuccess() { toast.success('FAQ import cancelled.'); refresh(); }, onError(error) { toast.error(getApiErrorMessage(error, 'FAQ import could not be cancelled.')); } });
  const list = imports.data?.imports || [];
  const needsAttention = list.filter((item) => item.status === 'awaiting_review' || item.job_status === 'failed').length;
  return <CollapsibleKnowledgeSection sectionId="faq-imports" title="FAQ imports" description="Review questions, answers, duplicates and conflicts before creating drafts."
    summary={needsAttention > 0 ? <Badge variant="warning">{needsAttention} need review</Badge> : list.length ? <Badge variant="neutral">{list.length} imports</Badge> : undefined}
    actions={<Button size="icon-sm" variant="ghost" aria-label="Refresh FAQ imports" onClick={refresh}><RefreshCw className="size-4" /></Button>}>
    {imports.isLoading && <State icon={LoaderCircle} text="Loading FAQ imports..." spin />}
    {imports.isError && <State icon={CircleX} text="FAQ imports could not be loaded." action={<Button size="sm" variant="outline" onClick={() => imports.refetch()}>Retry</Button>} />}
    {!imports.isLoading && !imports.isError && !list.length && <State icon={FileQuestion} text="No FAQ imports yet." />}
    {list.length > 0 && <div className="grid gap-4 xl:grid-cols-[16rem_minmax(0,1fr)]"><div className="divide-y border-r border-border pr-3">{list.map((item) => <button key={item.id || item.job_id} className={cn('w-full px-2 py-3 text-left hover:bg-surface-muted', item.id === activeId && 'bg-primary-soft')} onClick={() => { if (item.id) { setSelectedId(item.id); setPage(1); } }} disabled={!item.id}><span className="block truncate text-xs font-semibold">{item.filename}</span><span className="mt-1 flex items-center gap-2 text-[0.6875rem] text-muted-foreground"><Badge variant={item.job_status === 'failed' ? 'danger' : item.status === 'confirmed' ? 'success' : 'warning'}>{item.status || item.job_stage}</Badge>{item.job_progress}%</span>{item.error_code && <span className="mt-1 block text-[0.6875rem] text-danger">{item.error_code}</span>}</button>)}</div><div className="min-w-0">{detail.isLoading && <State icon={LoaderCircle} text="Loading FAQ review..." spin />}{detail.isError && <State icon={CircleX} text="FAQ review could not be loaded." action={<Button size="sm" variant="outline" onClick={() => detail.refetch()}>Retry</Button>} />}{detail.data && <ImportDetail data={detail.data} canManage={canManage} status={status} flag={flag} search={search} page={page} setFilters={(next) => { if ('status' in next) setStatus(next.status); if ('flag' in next) setFlag(next.flag); if ('search' in next) setSearch(next.search || ''); setPage(next.page || 1); }} refresh={refresh} confirm={(shouldPublish) => confirm.mutate(shouldPublish)} publish={() => publish.mutate()} cancel={() => cancel.mutate()} pending={confirm.isPending || publish.isPending || cancel.isPending} />}</div></div>}
  </CollapsibleKnowledgeSection>;
}

function ImportDetail({ data, canManage, status, flag, search, page, setFilters, refresh, confirm, publish, cancel, pending }: { data: Awaited<ReturnType<typeof getFaqImport>>; canManage: boolean; status?: FaqPairStatus; flag?: Flag; search: string; page: number; setFilters: (value: { status?: FaqPairStatus; flag?: Flag; search?: string; page?: number }) => void; refresh: () => void; confirm: (publish: boolean) => void; publish: () => void; cancel: () => void; pending: boolean }) {
  const item = data.import;
  const [mapping, setMapping] = useState<Record<string, FaqField | null>>(item.column_mapping);
  const [savingMapping, setSavingMapping] = useState(false);
  const reviewable = item.status === 'awaiting_review';
  const rejected = Number(item.invalid_pair_count);
  const blockers = Number(item.blocking_pair_count);
  const unresolved = Number(item.unresolved_flag_count);
  return <div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">{item.filename}</h3><p className="mt-1 text-[0.6875rem] text-muted-foreground">{item.source_format} / {item.encoding} / {item.newline_style}</p></div><div className="flex gap-2"><Badge variant="success">{item.valid_pair_count} valid</Badge><Badge variant="warning">{item.warning_pair_count} warnings</Badge><Badge variant={rejected ? 'danger' : 'neutral'}>{item.invalid_pair_count} rejected</Badge></div></div>
    {item.headers.length > 0 && <div><h4 className="text-xs font-semibold">Column mapping</h4><div className="mt-2 grid gap-2 sm:grid-cols-2">{item.headers.map((header) => <label key={header} className="space-y-1 rounded-md border border-border p-2"><span className="flex justify-between gap-2 text-[0.6875rem]"><span className="truncate font-medium">{header}</span><span className="text-muted-foreground">{Math.round((item.mapping_confidence[header] || 0) * 100)}%</span></span><select className={selectClass} value={mapping[header] || ''} disabled={!canManage || !reviewable} onChange={(event) => setMapping((current) => ({ ...current, [header]: (event.target.value || null) as FaqField | null }))}><option value="">Unmapped</option>{fields.map((field) => <option key={field} value={field} disabled={Object.entries(mapping).some(([key, value]) => key !== header && value === field)}>{field}</option>)}</select></label>)}</div>{item.ambiguous_columns.length > 0 && <p className="mt-2 text-xs text-warning"><AlertTriangle className="mr-1 inline size-3.5" />{item.ambiguous_columns.length} ambiguous mapping(s) need review.</p>}{canManage && reviewable && <Button size="sm" variant="outline" className="mt-3" disabled={savingMapping} onClick={async () => { setSavingMapping(true); try { await updateFaqMapping(item.id!, mapping); refresh(); toast.success('FAQ mapping saved.'); } catch (error) { toast.error(getApiErrorMessage(error, 'Mapping could not be saved.')); } finally { setSavingMapping(false); } }}><Save className="size-4" /> Revalidate mapping</Button>}</div>}
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="relative min-w-52 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search FAQ questions" className="h-8 pl-8 text-xs" value={search} onChange={(event) => setFilters({ search: event.target.value })} placeholder="Search questions" /></div><div className="flex flex-wrap gap-1">{([undefined, 'valid', 'warning', 'rejected'] as const).map((value) => <Button key={value || 'all'} size="sm" variant={status === value && !flag ? 'default' : 'ghost'} onClick={() => setFilters({ status: value, flag: undefined })}>{value || 'all'}</Button>)}<Button size="sm" variant={flag === 'duplicate' ? 'default' : 'ghost'} onClick={() => setFilters({ flag: 'duplicate', status: undefined })}>duplicates</Button><Button size="sm" variant={flag === 'conflict' ? 'default' : 'ghost'} onClick={() => setFilters({ flag: 'conflict', status: undefined })}>conflicts</Button></div></div>
    <div className="space-y-2">{data.pairs.map((pair) => <PairRow key={pair.id} pair={pair} canManage={canManage && reviewable} importId={item.id!} refresh={refresh} />)}{!data.pairs.length && <p className="py-6 text-center text-xs text-muted-foreground">No FAQ pairs match this view.</p>}</div>
    {data.total > data.limit && <div className="flex items-center justify-end gap-2"><span className="text-[0.6875rem] text-muted-foreground">Page {page} of {Math.ceil(data.total / data.limit)}</span><Button size="icon-sm" variant="outline" aria-label="Previous FAQ pairs" disabled={page <= 1} onClick={() => setFilters({ page: page - 1 })}><ChevronLeft className="size-4" /></Button><Button size="icon-sm" variant="outline" aria-label="Next FAQ pairs" disabled={page * data.limit >= data.total} onClick={() => setFilters({ page: page + 1 })}><ChevronRight className="size-4" /></Button></div>}
    {!canManage && <p className="text-xs text-warning">This import is read-only for your role.</p>}
    {canManage && reviewable && <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={pending || blockers > 0 || unresolved > 0} onClick={() => confirm(false)}><Check className="size-4" /> Confirm as drafts</Button><Button size="sm" disabled={pending || blockers > 0 || unresolved > 0} onClick={() => confirm(true)}><Check className="size-4" /> Confirm &amp; publish</Button><Button size="sm" variant="ghost" disabled={pending} onClick={cancel}><X className="size-4" /> Cancel</Button></div>}
    {canManage && item.status === 'confirmed' && <Button size="sm" disabled={pending} onClick={publish}><Check className="size-4" /> Publish approved FAQs</Button>}
  </div>;
}

function showPublishResult(result: BulkPublishResult) {
  if (result.published) toast.success(`${result.published} FAQ${result.published === 1 ? '' : 's'} published and queued for indexing.`);
  if (result.already_published) toast.info(`${result.already_published} FAQ${result.already_published === 1 ? ' was' : 's were'} already published.`);
  if (result.failed) toast.error(`${result.failed} FAQ${result.failed === 1 ? '' : 's'} could not be published.`);
  if (!result.requested) toast.info('This import has no approved FAQ drafts to publish.');
}

function PairRow({ pair, canManage, importId, refresh }: { pair: FaqImportPair; canManage: boolean; importId: string; refresh: () => void }) {
  const [editing, setEditing] = useState(false);
  const [question, setQuestion] = useState(pair.safe_preview.question);
  const [answer, setAnswer] = useState(pair.safe_preview.answer);
  const [category, setCategory] = useState(pair.safe_preview.category || '');
  const [saving, setSaving] = useState(false);
  const issues = [...pair.errors.map((issue) => issue.message), ...pair.warnings.map((warning) => typeof warning === 'string' ? warning.replaceAll('_', ' ') : warning.message)];
  const flagged = Boolean(pair.duplicate_of || pair.conflict_with);
  async function act(task: () => Promise<unknown>) { setSaving(true); try { await task(); refresh(); } catch (error) { toast.error(getApiErrorMessage(error, 'FAQ pair could not be updated.')); } finally { setSaving(false); } }
  return <article className={cn('rounded-md border border-border p-3', pair.validation_status === 'rejected' && 'border-danger/30 bg-danger-soft/30', pair.validation_status === 'warning' && 'border-warning/30 bg-warning-soft/20', pair.review_decision === 'exclude' && 'opacity-60')}><div className="flex flex-wrap items-start justify-between gap-2"><div className="flex gap-2"><Badge variant={pair.validation_status === 'valid' ? 'success' : pair.validation_status === 'warning' ? 'warning' : 'danger'}>{pair.validation_status}</Badge><span className="text-[0.6875rem] text-muted-foreground">Pair {pair.source_pair_number} / {Math.round(Number(pair.confidence) * 100)}%</span>{pair.review_decision !== 'pending' && <Badge variant="neutral">{pair.review_decision}</Badge>}</div>{flagged && <div className="flex gap-1">{pair.duplicate_of && <Badge variant="warning">duplicate of {pair.duplicate_of}</Badge>}{pair.conflict_with && <Badge variant="danger">conflicts with {pair.conflict_with}</Badge>}</div>}</div>{editing ? <div className="mt-3 space-y-2"><Input aria-label="Question" value={question} onChange={(event) => setQuestion(event.target.value)} /><textarea aria-label="Answer" className="min-h-24 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-xs" value={answer} onChange={(event) => setAnswer(event.target.value)} /><Input aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)} /><div className="flex gap-1"><Button size="sm" disabled={saving} onClick={() => act(async () => { await correctFaqPair(importId, pair.id, { question, answer, category }); setEditing(false); })}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div></div> : <div className="mt-3"><h5 className="text-xs font-semibold">{pair.safe_preview.question || 'Missing question'}</h5><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{pair.safe_preview.answer || 'Missing answer'}</p>{pair.safe_preview.category && <p className="mt-2 text-[0.6875rem] text-muted-foreground">Topic: {pair.safe_preview.category}</p>}{issues.length > 0 && <p className="mt-2 text-[0.6875rem] text-warning">{issues.join(' ')}</p>}{canManage && <div className="mt-2 flex flex-wrap gap-1"><Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>{flagged && <><Button size="sm" variant="outline" disabled={saving || pair.validation_status === 'rejected'} onClick={() => act(() => decideFaqPair(importId, pair.id, 'include'))}>Include</Button><Button size="sm" variant="ghost" disabled={saving} onClick={() => act(() => decideFaqPair(importId, pair.id, 'exclude'))}>Exclude</Button></>}</div>}</div>}</article>;
}

function State({ icon: Icon, text, spin = false, action }: { icon: typeof FileQuestion; text: string; spin?: boolean; action?: React.ReactNode }) { return <div className="grid min-h-32 place-items-center text-center"><div><Icon className={cn('mx-auto size-6 text-muted-foreground', spin && 'animate-spin')} /><p className="mt-2 text-xs text-muted-foreground">{text}</p>{action && <div className="mt-3">{action}</div>}</div></div>; }
