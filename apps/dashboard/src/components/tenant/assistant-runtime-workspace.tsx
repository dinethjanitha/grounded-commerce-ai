'use client';
import { useQuery } from '@tanstack/react-query';
import { Bot, CheckCircle2, CircleDashed, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getAssistantRuntimeStatus } from '@/lib/tenant/client';

export function AssistantRuntimeWorkspace() {
  const query = useQuery({ queryKey: ['assistant-runtime-status'], queryFn: getAssistantRuntimeStatus });
  if (query.isLoading) return <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading runtime status...</div>;
  if (query.isError || !query.data) return <p role="alert" className="text-xs text-danger">Agent runtime status is unavailable.</p>;
  const status = query.data;
  return (
    <details className="rounded-lg border bg-surface" open={false}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold">
        <Bot className="size-4" />
        Agent runtime controls
        <Badge variant="neutral" className="ml-auto text-[0.6875rem] font-medium">{status.mode} runtime</Badge>
      </summary>
      <div className="space-y-4 border-t p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold"><CircleDashed className="size-3.5" />{status.mode} runtime</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-2.5 py-1 text-warning"><ShieldCheck className="size-3.5" />Production traffic protected</span>
        </div>
        <div className="grid gap-2 text-xs sm:grid-cols-3">
          <div className="rounded-md border bg-surface-subtle p-3"><p className="text-muted-foreground">Tool iterations</p><p className="mt-1 text-lg font-semibold">{status.limits.max_tool_iterations}</p></div>
          <div className="rounded-md border bg-surface-subtle p-3"><p className="text-muted-foreground">Graph steps</p><p className="mt-1 text-lg font-semibold">{status.limits.max_graph_steps}</p></div>
          <div className="rounded-md border bg-surface-subtle p-3"><p className="text-muted-foreground">Repair attempts</p><p className="mt-1 text-lg font-semibold">{status.limits.max_response_repairs}</p></div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(status.capabilities).map(([name, enabled]) => (
            <div key={name} className="flex items-center gap-2 text-xs">
              <CheckCircle2 className="size-3.5 text-success" />
              {name.replaceAll('_', ' ')}
              <span className="ml-auto text-muted-foreground">{enabled ? 'available' : 'disabled'}</span>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
