'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, FileText, LoaderCircle, RotateCcw, Search, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CollapsibleKnowledgeSection } from '@/components/tenant/collapsible-knowledge-section';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/auth/client';
import {
  cancelDocumentImport, cancelDocumentImportJob, confirmDocumentImport, correctDocumentChunk, decideDocumentChunk, getDocumentImport,
  getDocumentImports, retryDocumentImport, updateDocumentImportMetadata, type DocumentImportChunk,
} from '@/lib/tenant/client';
import { cn } from '@/lib/utils';

type ChunkStatus = 'valid' | 'warning' | 'rejected';

export function DocumentImportReview({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ChunkStatus | undefined>();
  const [heading, setHeading] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const imports = useQuery({ queryKey: ['document-imports'], queryFn: getDocumentImports,
    refetchInterval: (query) => query.state.data?.imports.some((item) => ['queued', 'processing'].includes(item.job_status)) ? 2000 : false });
  const selectedId = activeId || imports.data?.imports.find((item) => item.id)?.id || null;
  const detail = useQuery({ queryKey: ['document-import', selectedId, page, status, heading, search],
    queryFn: () => getDocumentImport(selectedId!, { page, status, heading, search: search || undefined }), enabled: Boolean(selectedId) });
  const refresh = () => { queryClient.invalidateQueries({ queryKey: ['document-imports'] }); queryClient.invalidateQueries({ queryKey: ['document-import'] }); };
  const confirm = useMutation({ mutationFn: () => confirmDocumentImport(selectedId!), onSuccess() { toast.success('Document draft created.'); refresh(); }, onError(error) { toast.error(getApiErrorMessage(error, 'Document could not be confirmed.')); } });
  const cancel = useMutation({ mutationFn: () => cancelDocumentImport(selectedId!), onSuccess() { toast.success('Document import cancelled.'); refresh(); }, onError(error) { toast.error(getApiErrorMessage(error, 'Document could not be cancelled.')); } });
  const retry = useMutation({ mutationFn: retryDocumentImport, onSuccess() { toast.success('Document queued for retry.'); refresh(); }, onError(error) { toast.error(getApiErrorMessage(error, 'Document could not be retried.')); } });
  const cancelJob = useMutation({ mutationFn: cancelDocumentImportJob, onSuccess() { toast.success('Document processing cancelled.'); refresh(); }, onError(error) { toast.error(getApiErrorMessage(error, 'Document processing could not be cancelled.')); } });
  const items = imports.data?.imports || [];
  const needsAttention = items.filter((item) => item.status === 'awaiting_review' || item.job_status === 'failed').length;
  const summary = needsAttention > 0 ? <Badge variant="warning">{needsAttention} need review</Badge> : items.length ? <Badge variant="neutral">{items.length} imports</Badge> : undefined;
  if (imports.isLoading) return <CollapsibleKnowledgeSection sectionId="document-extraction" title="Document extraction"><State icon={LoaderCircle} text="Loading document imports..." spin /></CollapsibleKnowledgeSection>;
  if (imports.isError) return <CollapsibleKnowledgeSection sectionId="document-extraction" title="Document extraction" summary={<Badge variant="danger">Unavailable</Badge>}><State icon={AlertTriangle} text="Document imports could not be loaded." /></CollapsibleKnowledgeSection>;
  if (!items.length) return <CollapsibleKnowledgeSection sectionId="document-extraction" title="Document extraction" description="PDF, DOCX, text, and Markdown imports will appear here."><State icon={FileText} text="No document imports yet." /></CollapsibleKnowledgeSection>;
  return <CollapsibleKnowledgeSection sectionId="document-extraction" title="Document extraction" description="Review hierarchical PDF, DOCX, text, and Markdown extraction before creating a draft." summary={summary} contentClassName="space-y-4">
    <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Document imports">{items.map((item) => <div key={item.job_id} className={cn('min-w-52 rounded-md border px-3 py-2', selectedId === item.id && 'border-primary bg-primary-soft')}><button type="button" onClick={() => { setActiveId(item.id); setPage(1); }} disabled={!item.id} className="block w-full text-left"><span className="flex items-center justify-between gap-2"><span className="truncate text-xs font-semibold">{item.filename}</span><Badge variant={item.job_status === 'failed' ? 'danger' : item.status === 'confirmed' ? 'success' : item.status === 'awaiting_review' ? 'warning' : 'neutral'}>{item.job_status === 'processing' ? `${item.job_stage} ${item.job_progress}%` : item.status || item.job_status}</Badge></span><span className="mt-1 block text-[0.6875rem] text-muted-foreground">{item.file_extension.toUpperCase()} / attempt {item.attempts}</span>{item.job_status === 'failed' && <span className="mt-2 block text-[0.6875rem] text-danger">{item.error_message || 'Extraction failed.'}</span>}</button><div className="flex gap-1">{item.job_status === 'failed' && canManage && <Button size="sm" variant="outline" className="mt-2" disabled={retry.isPending} onClick={() => retry.mutate(item.job_id)}><RotateCcw className="size-3.5" /> Retry</Button>}{canManage && !item.id && ['queued', 'processing'].includes(item.job_status) && <Button size="sm" variant="ghost" className="mt-2" disabled={cancelJob.isPending} onClick={() => cancelJob.mutate(item.job_id)}><X className="size-3.5" /> Cancel</Button>}</div></div>)}</div>
    {detail.isLoading && <State icon={LoaderCircle} text="Loading document preview..." spin />}
    {detail.isError && <State icon={AlertTriangle} text="Document preview could not be loaded." />}
    {detail.data && <DocumentDetail key={detail.data.import.id} data={detail.data} canManage={canManage} page={page} setPage={setPage} status={status} setStatus={(value) => { setStatus(value); setPage(1); }} heading={heading} setHeading={(value) => { setHeading(value); setPage(1); }} search={search} setSearch={(value) => { setSearch(value); setPage(1); }} refresh={refresh} confirm={() => confirm.mutate()} cancel={() => cancel.mutate()} pending={confirm.isPending || cancel.isPending} />}
  </CollapsibleKnowledgeSection>;
}

function DocumentDetail({ data, canManage, page, setPage, status, setStatus, heading, setHeading, search, setSearch, refresh, confirm, cancel, pending }: {
  data: Awaited<ReturnType<typeof getDocumentImport>>; canManage: boolean; page: number; setPage: (page: number) => void;
  status?: ChunkStatus; setStatus: (status?: ChunkStatus) => void; heading?: string; setHeading: (heading?: string) => void;
  search: string; setSearch: (search: string) => void; refresh: () => void; confirm: () => void; cancel: () => void; pending: boolean;
}) {
  const item = data.import;
  const reviewable = item.status === 'awaiting_review';
  const [title, setTitle] = useState(item.title || '');
  const [kind, setKind] = useState<'article' | 'policy'>(item.knowledge_kind || 'article');
  const [language, setLanguage] = useState(item.language || 'en');
  const [tags, setTags] = useState((item.tags || []).join(', '));
  const [saving, setSaving] = useState(false);
  async function saveMetadata() { setSaving(true); try { await updateDocumentImportMetadata(item.id!, { title, knowledge_kind: kind, language, tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean) }); toast.success('Document metadata saved.'); refresh(); } catch (error) { toast.error(getApiErrorMessage(error, 'Metadata could not be saved.')); } finally { setSaving(false); } }
  return <div className="space-y-4">
    <div className="grid gap-2 md:grid-cols-[1fr_9rem_6rem_1fr_auto]"><Input aria-label="Document title" value={title} disabled={!canManage || !reviewable} onChange={(event) => setTitle(event.target.value)} /><select aria-label="Knowledge type" value={kind} disabled={!canManage || !reviewable} onChange={(event) => setKind(event.target.value as 'article' | 'policy')} className="h-9 rounded-md border border-border-strong bg-surface px-2 text-xs"><option value="article">Article</option><option value="policy">Policy</option></select><Input aria-label="Language" value={language} disabled={!canManage || !reviewable} onChange={(event) => setLanguage(event.target.value)} /><Input aria-label="Tags" value={tags} disabled={!canManage || !reviewable} onChange={(event) => setTags(event.target.value)} placeholder="shipping, returns" />{canManage && reviewable && <Button size="sm" variant="outline" disabled={saving} onClick={saveMetadata}>Save</Button>}</div>
    <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-48 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search document chunks" value={search} onChange={(event) => setSearch(event.target.value)} className="h-8 pl-8 text-xs" placeholder="Search extracted content" /></div><select aria-label="Section filter" value={heading || ''} onChange={(event) => setHeading(event.target.value || undefined)} className="h-8 max-w-64 rounded-md border border-border-strong bg-surface px-2 text-xs"><option value="">All sections</option>{data.headings.map((entry) => <option key={`${entry.first_chunk}-${entry.heading_title}`} value={entry.heading_title}>{entry.heading_title}</option>)}</select>{([undefined, 'valid', 'warning', 'rejected'] as const).map((value) => <Button key={value || 'all'} size="sm" variant={status === value ? 'default' : 'ghost'} onClick={() => setStatus(value)}>{value || 'all'}</Button>)}</div>
    {(item.warnings || []).length > 0 && <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning">{item.warnings.join(' ')}</div>}
    <div className="space-y-2">{data.chunks.map((chunk) => <ChunkRow key={chunk.id} importId={item.id!} chunk={chunk} canManage={canManage && reviewable} refresh={refresh} />)}{!data.chunks.length && <p className="py-8 text-center text-xs text-muted-foreground">No chunks match this view.</p>}</div>
    {data.total > data.limit && <div className="flex items-center justify-end gap-2"><span className="text-[0.6875rem] text-muted-foreground">Page {page} of {Math.ceil(data.total / data.limit)}</span><Button size="icon-sm" variant="outline" aria-label="Previous document chunks" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="icon-sm" variant="outline" aria-label="Next document chunks" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div>}
    {!canManage && <p className="text-xs text-warning">This import is read-only for your role.</p>}{canManage && reviewable && <div className="flex gap-2"><Button size="sm" disabled={pending || Number(item.blocking_chunk_count) > 0} onClick={confirm}><Check className="size-4" /> Confirm document</Button><Button size="sm" variant="ghost" disabled={pending} onClick={cancel}><X className="size-4" /> Cancel</Button></div>}
  </div>;
}

function ChunkRow({ importId, chunk, canManage, refresh }: { importId: string; chunk: DocumentImportChunk; canManage: boolean; refresh: () => void }) {
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState(chunk.corrected_content || chunk.content);
  const [saving, setSaving] = useState(false);
  async function act(task: () => Promise<unknown>) { setSaving(true); try { await task(); refresh(); } catch (error) { toast.error(getApiErrorMessage(error, 'Chunk could not be updated.')); } finally { setSaving(false); } }
  return <article className={cn('border-l-2 border-border px-3 py-2', chunk.review_status === 'warning' && 'border-warning bg-warning-soft/20', chunk.review_status === 'rejected' && 'border-danger bg-danger-soft/20', chunk.review_decision === 'exclude' && 'opacity-60')}><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap items-center gap-2"><Badge variant={chunk.review_status === 'valid' ? 'success' : chunk.review_status === 'warning' ? 'warning' : 'danger'}>{chunk.review_status}</Badge><span className="text-[0.6875rem] text-muted-foreground">Chunk {Number(chunk.chunk_index) + 1} / {chunk.chunk_type}{chunk.page_number ? ` / page ${chunk.page_number}` : ''} / {chunk.estimated_tokens} tokens</span>{chunk.review_decision === 'exclude' && <Badge variant="neutral">excluded</Badge>}</div><span className="max-w-full truncate text-[0.6875rem] text-muted-foreground">{chunk.hierarchy_path.join(' > ') || chunk.heading_title}</span></div>{editing ? <div className="mt-2 space-y-2"><textarea aria-label="Chunk content" className="min-h-28 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-xs leading-5" value={content} onChange={(event) => setContent(event.target.value)} /><div className="flex gap-1"><Button size="sm" disabled={saving} onClick={() => act(async () => { await correctDocumentChunk(importId, chunk.id, content); setEditing(false); })}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div></div> : <><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5">{chunk.corrected_content || chunk.content}</p>{chunk.warnings.length > 0 && <p className="mt-2 text-[0.6875rem] text-warning">{chunk.warnings.join(' ')}</p>}{canManage && <div className="mt-2 flex gap-1"><Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button><Button size="sm" variant="ghost" disabled={saving} onClick={() => act(() => decideDocumentChunk(importId, chunk.id, chunk.review_decision === 'include' ? 'exclude' : 'include'))}>{chunk.review_decision === 'include' ? 'Exclude' : 'Include'}</Button></div>}</>}</article>;
}

function State({ icon: Icon, text, spin = false }: { icon: typeof FileText; text: string; spin?: boolean }) { return <div className="grid min-h-32 place-items-center text-center"><div><Icon className={cn('mx-auto size-6 text-muted-foreground', spin && 'animate-spin')} /><p className="mt-2 text-xs text-muted-foreground">{text}</p></div></div>; }
