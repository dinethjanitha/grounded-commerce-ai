import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { TeamWorkspace } from '@/components/tenant/team-workspace';
import { AgentOperationsWorkspace } from '@/components/tenant/agent-operations-workspace';
import { PageHeader } from '@/components/layout/page-header';
import { getAuthProfile } from '@/lib/auth/cookies';
import type { TenantRole } from '@/lib/tenant/client';

export const metadata = { title: 'Team members' };

export default async function TeamPage() {
  const profile = await getAuthProfile();
  if (!profile) redirect('/login');
  const role = profile.user.role as TenantRole;
  const canManage = role === 'owner' || role === 'admin';
  return <div className="space-y-5"><PageHeader eyebrow="Workspace administration" title="Team members" description="Invite collaborators, assign least-privilege roles, revoke access, and transfer company ownership." />{canManage ? <><TeamWorkspace currentUserId={profile.user.id} currentRole={role} /><AgentOperationsWorkspace currentUserId={profile.user.id} currentRole={role} /></> : <div className="space-y-4"><div className="rounded-lg border bg-surface p-6"><ShieldCheck className="size-8 text-warning" /><h2 className="mt-4 text-base font-semibold">Administrative access required</h2><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">Only company owners and administrators can view or manage the member directory.</p></div><AgentOperationsWorkspace currentUserId={profile.user.id} currentRole={role} /></div>}</div>;
}
