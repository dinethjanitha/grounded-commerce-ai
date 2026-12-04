import { UserRoundPlus } from 'lucide-react';
import { TenantDashboardOverview } from '@/components/dashboard/tenant-dashboard-overview';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getAuthProfile } from '@/lib/auth/cookies';
import { TenantUsageWorkspace } from '@/components/tenant/usage-workspace';

export default async function DashboardPage() {
  const profile = await getAuthProfile();
  const firstName = profile?.user.full_name.split(/\s+/)[0] || 'there';
  return <div className="space-y-4 lg:space-y-5">
    <PageHeader title={`Welcome back, ${firstName}`} description="Live customer operations, team activity, and assistant performance." actions={<><Badge variant="outline" className="h-9 rounded-md px-3"><span className="size-1.5 rounded-full bg-success"/>Live workspace</Badge><Button asChild size="sm"><a href="/dashboard/team"><UserRoundPlus className="size-4"/>Invite member</a></Button></>}/>
    <TenantDashboardOverview/>
    <TenantUsageWorkspace canManage={profile?.user.role==='owner'||profile?.user.role==='admin'}/>
  </div>;
}
