import { Badge } from '@/components/ui/badge';
import { CompanyWorkspace } from '@/components/tenant/company-workspace';
import { PageHeader } from '@/components/layout/page-header';
import { getAuthProfile } from '@/lib/auth/cookies';
import { WidgetInstallationWorkspace } from '@/components/tenant/widget-installation-workspace';

export const metadata = { title: 'Company settings' };

export default async function CompanyPage() {
  const profile = await getAuthProfile();
  const role = profile?.user.role || 'viewer';
  const canManage = role === 'owner' || role === 'admin';
  return <div className="space-y-5"><PageHeader eyebrow="Workspace administration" title="Company settings" description="Manage workspace identity, regional defaults, lifecycle state, and plan usage." actions={<Badge variant={canManage ? 'default' : 'neutral'}>{role.replace(/^./, (letter) => letter.toUpperCase())} access</Badge>} /><CompanyWorkspace canManage={canManage} /><WidgetInstallationWorkspace canManage={canManage}/></div>;
}
