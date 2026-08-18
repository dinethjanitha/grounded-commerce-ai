import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { getAuthProfile } from '@/lib/auth/cookies';
import { HandoffPolicyWorkspace } from '@/components/tenant/handoff-policy-workspace';
export const metadata={title:'Handoff policy'};
export default async function HandoffPolicyPage(){const profile=await getAuthProfile();if(!profile)redirect('/login');const canManage=profile.user.role==='owner'||profile.user.role==='admin';return <div className="space-y-5"><PageHeader eyebrow="Automation guardrails" title="Handoff policy" description="Configure deterministic triggers, bounded thresholds, and customer-safe queue wording." actions={<Badge variant={canManage?'default':'neutral'}>{canManage?'Administrator':'Read only'}</Badge>}/><HandoffPolicyWorkspace canManage={canManage}/></div>}
