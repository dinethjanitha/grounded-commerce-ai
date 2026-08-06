'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Database, LoaderCircle, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CollapsibleKnowledgeSection } from '@/components/tenant/collapsible-knowledge-section';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getKnowledgeIndexStatus, retryKnowledgeIndexJob } from '@/lib/tenant/client';

export function KnowledgeIndexStatus({ canManage }: { canManage: boolean }) {
  const queryClient=useQueryClient();
  const query=useQuery({ queryKey:['knowledge-index-status'],queryFn:getKnowledgeIndexStatus,refetchInterval:5000 });
  const retry=useMutation({ mutationFn:retryKnowledgeIndexJob,onSuccess(){ toast.success('Index job queued for retry.'); queryClient.invalidateQueries({queryKey:['knowledge-index-status']}); },
    onError(error){ toast.error(getApiErrorMessage(error,'Index job could not be retried.')); } });
  const config=query.data?.configuration;
  const summary = query.data?.summary;
  return <CollapsibleKnowledgeSection sectionId="vector-index" title="Vector index" description="Published knowledge indexing and embedding configuration."
    summary={<>{config && <Badge variant={config.status==='active'?'success':config.status==='building'?'warning':'neutral'}>{config.status}</Badge>}{Number(summary?.pending || 0) > 0 && <Badge variant="warning">{summary!.pending} pending</Badge>}{Number(summary?.failed || 0) > 0 && <Badge variant="danger">{summary!.failed} failed</Badge>}</>}
    contentClassName="space-y-4">{query.isLoading && <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading index status...</div>}
      {query.isError && <div className="flex items-center gap-2 text-xs text-danger"><CircleAlert className="size-4" />Index status is unavailable.</div>}
      {!query.isLoading && !config && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Database className="size-4" />The index generation initializes when the indexing worker starts.</div>}
      {config && <div className="grid gap-3 text-xs sm:grid-cols-4"><Metric label="Provider" value={config.provider}/><Metric label="Model" value={config.model}/><Metric label="Dimension" value={String(config.dimension)}/><Metric label="Generation" value={String(config.generation)}/></div>}
      {summary && <div className="grid gap-3 sm:grid-cols-3"><Metric label="Indexed jobs" value={String(summary.indexed)}/><Metric label="Pending" value={String(summary.pending)}/><Metric label="Failed" value={String(summary.failed)}/></div>}
      {query.data?.jobs.some(job=>job.status==='failed') && <div className="divide-y border-t">{query.data.jobs.filter(job=>job.status==='failed').map(job=><div key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"><div><p className="font-semibold">{job.title || 'Knowledge index job'}</p><p className="mt-1 text-muted-foreground">{job.error_message || 'Indexing failed.'} Attempt {job.attempts} of {job.max_attempts}</p></div>{canManage && <Button size="sm" variant="outline" onClick={()=>retry.mutate(job.id)} disabled={retry.isPending}><RefreshCw className="size-4" />Retry</Button>}</div>)}</div>}
    </CollapsibleKnowledgeSection>;
}

function Metric({label,value}:{label:string;value:string}) { return <div><p className="text-[0.6875rem] text-muted-foreground">{label}</p><p className="mt-1 font-semibold">{value}</p></div>; }
