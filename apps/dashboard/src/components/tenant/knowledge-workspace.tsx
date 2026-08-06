'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, BookOpenText, Check, FileClock, LoaderCircle, Plus, Search, Send, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import {
  archiveKnowledgeItem, bulkPublishKnowledgeItems, createKnowledgeItem, getKnowledgeItem, getKnowledgeItems,
  publishKnowledgeItem, updateKnowledgeItem, type KnowledgeItem, type KnowledgeKind, type KnowledgeStatus,
} from '@/lib/tenant/client';
import { knowledgeCreateSchema, type KnowledgeCreateValues } from '@/lib/tenant/schemas';
import { cn } from '@/lib/utils';

const inputClass = 'h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/25';
const textAreaClass = 'min-h-56 w-full resize-y rounded-md border border-border-strong bg-surface px-3 py-2.5 text-xs leading-5 text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/25';

export function KnowledgeWorkspace({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<KnowledgeKind | ''>('');
  const [status, setStatus] = useState<KnowledgeStatus | ''>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [creating, setCreating] = useState(false);
  const listQuery = useQuery({
    queryKey: ['knowledge-items', search, kind, status],
    queryFn: () => getKnowledgeItems({ search, kind: kind || undefined, status: status || undefined }),
  });
  const detailQuery = useQuery({
    queryKey: ['knowledge-item', selectedId],
    queryFn: () => getKnowledgeItem(selectedId!),
    enabled: Boolean(selectedId),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['knowledge-items'] });
    if (selectedId) queryClient.invalidateQueries({ queryKey: ['knowledge-item', selectedId] });
  };
  const createMutation = useMutation({
    mutationFn: createKnowledgeItem,
    onSuccess(item) { toast.success('Draft knowledge item created.'); setCreating(false); setSelectedId(item.id); refresh(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Knowledge item could not be created.')); },
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: KnowledgeCreateValues }) => updateKnowledgeItem(id, values),
    onSuccess() { toast.success('Draft revision saved.'); refresh(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Knowledge revision could not be saved.')); },
  });
  const publishMutation = useMutation({
    mutationFn: publishKnowledgeItem,
    onSuccess() { toast.success('Knowledge published and queued for indexing.'); refresh(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Knowledge could not be published.')); },
  });
  const bulkPublishMutation = useMutation({
    mutationFn: bulkPublishKnowledgeItems,
    onSuccess(result) {
      setSelectedIds(new Set(result.results.filter((item) => item.status === 'failed').map((item) => item.item_id)));
      setConfirmBulk(false);
      refresh();
      if (result.published) toast.success(`${result.published} knowledge item${result.published === 1 ? '' : 's'} published and queued for indexing.`);
      if (result.already_published) toast.info(`${result.already_published} selected item${result.already_published === 1 ? ' was' : 's were'} already published.`);
      if (result.failed) toast.error(`${result.failed} item${result.failed === 1 ? '' : 's'} could not be published and remain selected.`);
    },
    onError(error) { setConfirmBulk(false); toast.error(getApiErrorMessage(error, 'Selected knowledge could not be published.')); },
  });
  const archiveMutation = useMutation({
    mutationFn: archiveKnowledgeItem,
    onSuccess() { toast.success('Knowledge archived.'); setSelectedId(null); refresh(); },
    onError(error) { toast.error(getApiErrorMessage(error, 'Knowledge could not be archived.')); },
  });
  const visibleDrafts = listQuery.data?.items.filter((item) => item.status === 'draft') || [];
  const selectedDraftIds = visibleDrafts.filter((item) => selectedIds.has(item.id)).map((item) => item.id);
  const allVisibleSelected = visibleDrafts.length > 0 && selectedDraftIds.length === visibleDrafts.length;

  function clearSelection() { setSelectedIds(new Set()); }
  function toggleItem(itemId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
      return next;
    });
  }

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      <Summary icon={BookOpenText} label="Knowledge items" value={String(listQuery.data?.total || 0)} />
      <Summary icon={FileClock} label="Drafts" value={String(visibleDrafts.length)} warning={visibleDrafts.length > 0} />
      <Summary icon={Check} label="Published" value={String(listQuery.data?.items.filter((item) => item.status === 'published').length || 0)} healthy />
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(18rem,0.72fr)_minmax(30rem,1.28fr)]">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div><CardTitle>Knowledge library</CardTitle><CardDescription>Manage the facts your assistant is allowed to use.</CardDescription></div>
          {canManage && <Button size="sm" onClick={() => { setCreating(true); setSelectedId(null); }}><Plus className="size-4" aria-hidden="true" /> Add knowledge</Button>}
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input value={search} onChange={(event) => { setSearch(event.target.value); clearSelection(); }} placeholder="Search titles and content" aria-label="Search knowledge" className="h-8 pl-8 text-xs" /></div>
            <div className="grid grid-cols-2 gap-2">
              <select value={kind} onChange={(event) => { setKind(event.target.value as KnowledgeKind | ''); clearSelection(); }} className={inputClass} aria-label="Filter by type"><option value="">All types</option><option value="product">Products</option><option value="faq">FAQs</option><option value="policy">Policies</option><option value="article">Articles</option></select>
              <select value={status} onChange={(event) => { setStatus(event.target.value as KnowledgeStatus | ''); clearSelection(); }} className={inputClass} aria-label="Filter by status"><option value="">All states</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select>
            </div>
          </div>
          {canManage && visibleDrafts.length > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border bg-surface-subtle px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium"><input type="checkbox" aria-label="Select all visible drafts" checked={allVisibleSelected} onChange={() => setSelectedIds(allVisibleSelected ? new Set() : new Set(visibleDrafts.map((item) => item.id)))} className="size-4 accent-primary" /> Select page drafts ({visibleDrafts.length})</label>
            {selectedDraftIds.length > 0 && <div className="flex items-center gap-2"><span className="text-[0.6875rem] text-muted-foreground">{selectedDraftIds.length} selected</span><Button size="sm" variant="outline" onClick={() => setConfirmBulk(true)} disabled={bulkPublishMutation.isPending}><Send className="size-4" /> Publish selected</Button></div>}
          </div>}
          <div className="mt-4 divide-y">
            {listQuery.isLoading && <div className="py-8 text-center text-xs text-muted-foreground">Loading knowledge...</div>}
            {listQuery.data?.items.map((item) => <KnowledgeRow key={item.id} item={item} selected={selectedId === item.id} selectable={canManage && item.status === 'draft'} checked={selectedIds.has(item.id)} onToggle={() => toggleItem(item.id)} onClick={() => { setCreating(false); setSelectedId(item.id); }} />)}
            {!listQuery.isLoading && !listQuery.data?.items.length && <div className="py-10 text-center"><BookOpenText className="mx-auto size-7 text-muted-foreground" aria-hidden="true" /><p className="mt-3 text-xs font-semibold">No knowledge items yet</p><p className="mt-1 text-[0.6875rem] text-muted-foreground">Create a manual draft now. File imports, extraction preview and embeddings will use the same versioned workflow.</p></div>}
          </div>
        </CardContent>
      </Card>
      {creating ? <Editor mode="create" canManage={canManage} pending={createMutation.isPending} onCancel={() => setCreating(false)} onSubmit={(values) => createMutation.mutate(values)} /> : selectedId && detailQuery.data ? <Editor mode="edit" item={detailQuery.data.item} version={detailQuery.data.versions[0]} canManage={canManage} pending={updateMutation.isPending} onSubmit={(values) => updateMutation.mutate({ id: selectedId, values })} onPublish={() => publishMutation.mutate(selectedId)} onArchive={() => archiveMutation.mutate(selectedId)} publishing={publishMutation.isPending} archiving={archiveMutation.isPending} /> : <EmptyEditor canManage={canManage} onCreate={() => setCreating(true)} />}
    </div>
    {confirmBulk && <BulkPublishDialog count={selectedDraftIds.length} pending={bulkPublishMutation.isPending} onClose={() => setConfirmBulk(false)} onConfirm={() => bulkPublishMutation.mutate(selectedDraftIds)} />}
  </div>;
}

function Editor({ mode, item, version, canManage, pending, onCancel, onSubmit, onPublish, onArchive, publishing, archiving }: { mode: 'create' | 'edit'; item?: KnowledgeItem; version?: { title: string; content: string; structured_data: Record<string, unknown> }; canManage: boolean; pending: boolean; onCancel?: () => void; onSubmit: (values: KnowledgeCreateValues) => void; onPublish?: () => void; onArchive?: () => void; publishing?: boolean; archiving?: boolean }) {
  const form = useForm<KnowledgeCreateValues>({ resolver: zodResolver(knowledgeCreateSchema), defaultValues: { kind: item?.kind || 'article', title: version?.title || '', content: version?.content || '', language: item?.language || 'en', tags: item?.tags || [], structured_data: version?.structured_data || {} } });
  const tags = useWatch({ control: form.control, name: 'tags' });
  useEffect(() => { if (version && item) form.reset({ kind: item.kind, title: version.title, content: version.content, language: item.language, tags: item.tags, structured_data: version.structured_data || {} }); }, [form, item, version]);
  return <Card><CardHeader className="flex-row items-start justify-between gap-3"><div><CardTitle>{mode === 'create' ? 'New knowledge draft' : 'Edit knowledge'}</CardTitle><CardDescription>{mode === 'create' ? 'Write a source that can be reviewed and published.' : `Revision ${item?.current_version} / ${item?.status}`}</CardDescription></div>{onCancel && <Button size="icon-sm" variant="ghost" onClick={onCancel} aria-label="Close editor"><X className="size-4" aria-hidden="true" /></Button>}</CardHeader><CardContent><form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate><div className="grid gap-3 sm:grid-cols-[10rem_1fr]"><div className="space-y-2"><Label htmlFor="knowledge_kind">Type</Label><select id="knowledge_kind" {...form.register('kind')} className={inputClass}><option value="article">Article</option><option value="product">Product</option><option value="faq">FAQ</option><option value="policy">Policy</option></select></div><div className="space-y-2"><Label htmlFor="knowledge_title">Title</Label><Input id="knowledge_title" {...form.register('title')} placeholder="Returns policy" aria-invalid={Boolean(form.formState.errors.title)} />{form.formState.errors.title && <p className="text-xs text-danger">{form.formState.errors.title.message}</p>}</div></div><div className="space-y-2"><Label htmlFor="knowledge_content">Content</Label><textarea id="knowledge_content" {...form.register('content')} className={textAreaClass} placeholder="Write the facts your assistant can use..." aria-invalid={Boolean(form.formState.errors.content)} />{form.formState.errors.content && <p className="text-xs text-danger">{form.formState.errors.content.message}</p>}</div><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="knowledge_language">Language</Label><Input id="knowledge_language" {...form.register('language')} placeholder="en" /></div><div className="space-y-2"><Label htmlFor="knowledge_tags">Tags</Label><Input id="knowledge_tags" value={(tags || []).join(', ')} onChange={(event) => form.setValue('tags', event.target.value.split(',').map((tag) => tag.trim()).filter(Boolean))} placeholder="returns, shipping" /></div></div>{!canManage && <p className="rounded-md border border-warning/25 bg-warning-soft px-3 py-2.5 text-xs text-warning">Administrative access is required to save or publish knowledge.</p>}<div className="flex flex-wrap gap-2"><Button size="sm" type="submit" disabled={!canManage || pending}>{pending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}{mode === 'create' ? 'Save draft' : 'Save revision'}</Button>{mode === 'edit' && item?.status === 'draft' && onPublish && <Button size="sm" type="button" variant="outline" onClick={onPublish} disabled={publishing}><Send className="size-4" aria-hidden="true" /> Publish</Button>}{mode === 'edit' && item?.status !== 'archived' && onArchive && <Button size="sm" type="button" variant="ghost" onClick={onArchive} disabled={archiving}><Archive className="size-4" aria-hidden="true" /> Archive</Button>}</div></form></CardContent></Card>;
}

function KnowledgeRow({ item, selected, selectable, checked, onToggle, onClick }: { item: KnowledgeItem; selected: boolean; selectable: boolean; checked: boolean; onToggle: () => void; onClick: () => void }) {
  return <div className={cn('flex items-start gap-2 transition-colors hover:bg-surface-muted', selected && 'bg-primary-soft')}>
    {selectable && <input type="checkbox" aria-label={`Select ${item.title}`} checked={checked} onChange={onToggle} className="ml-2 mt-5 size-4 shrink-0 accent-primary" />}
    <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-start gap-3 px-2 py-3 text-left"><span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-muted text-primary"><BookOpenText className="size-4" aria-hidden="true" /></span><span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate text-xs font-semibold">{item.title}</span><Badge variant={item.status === 'published' ? 'success' : item.status === 'draft' ? 'warning' : 'neutral'}>{item.status}</Badge></span><span className="mt-1 block truncate text-[0.6875rem] text-muted-foreground">{item.kind} / revision {item.current_version}{item.job_status === 'queued' ? ' / indexing queued' : ''}</span></span></button>
  </div>;
}

function BulkPublishDialog({ count, pending, onClose, onConfirm }: { count: number; pending: boolean; onClose: () => void; onConfirm: () => void }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="bulk-publish-title"><div className="w-full max-w-md rounded-lg border bg-surface shadow-2xl"><div className="flex items-start justify-between gap-3 border-b p-5"><div><h2 id="bulk-publish-title" className="text-base font-semibold">Publish {count} knowledge item{count === 1 ? '' : 's'}?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Each current draft revision will become customer-visible and queue an indexing job.</p></div><Button size="icon-sm" variant="ghost" aria-label="Close dialog" onClick={onClose} disabled={pending}><X className="size-4" /></Button></div><div className="flex justify-end gap-2 p-5"><Button size="sm" variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button><Button size="sm" onClick={onConfirm} disabled={pending}>{pending && <LoaderCircle className="size-4 animate-spin" />}<Send className="size-4" /> Publish selected</Button></div></div></div>;
}

function EmptyEditor({ canManage, onCreate }: { canManage: boolean; onCreate: () => void }) {
  return <Card className="min-h-80"><CardContent className="grid h-full min-h-80 place-items-center p-8 text-center"><div><Upload className="mx-auto size-8 text-muted-foreground" aria-hidden="true" /><h2 className="mt-4 text-sm font-semibold">Select knowledge to review</h2><p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-muted-foreground">Create a manual draft now. File imports, extraction preview and embeddings will use the same versioned workflow.</p>{canManage && <Button size="sm" className="mt-5" onClick={onCreate}><Plus className="size-4" aria-hidden="true" /> Add knowledge</Button>}</div></CardContent></Card>;
}

function Summary({ icon: Icon, label, value, warning = false, healthy = false }: { icon: typeof BookOpenText; label: string; value: string; warning?: boolean; healthy?: boolean }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className={cn('grid size-9 place-items-center rounded-md', healthy ? 'bg-success-soft text-success' : warning ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary')}><Icon className="size-4.5" aria-hidden="true" /></span><div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-0.5 text-sm font-semibold">{value}</p></div></CardContent></Card>;
}
