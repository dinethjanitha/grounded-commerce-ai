import { ShieldCheck } from 'lucide-react';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { QueueWorkspace } from '@/components/tenant/queue-workspace';
import { Badge } from '@/components/ui/badge';
import { getAuthProfile } from '@/lib/auth/cookies';

export const metadata={title:'Conversation queues'};
export default async function QueuesPage(){const profile=await getAuthProfile();if(!profile)redirect('/login');const canManage=profile.user.role==='owner'||profile.user.role==='admin';return <div className="space-y-5"><PageHeader eyebrow="Live operations" title="Conversation queues" description="Manage queue coverage, service targets, eligible agents, and operational tags." actions={<Badge variant={canManage?'default':'neutral'}>{canManage?'Administrator':'Read only'}</Badge>}/>{canManage?<QueueWorkspace/>:<div className="rounded-lg border bg-surface p-6"><ShieldCheck className="size-8 text-warning"/><h2 className="mt-4 text-base font-semibold">Administrative access required</h2><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">Only company owners and administrators can manage queues and routing configuration.</p></div>}</div>;}
