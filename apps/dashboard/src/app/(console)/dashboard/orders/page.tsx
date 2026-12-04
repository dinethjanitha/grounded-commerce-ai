import { CommerceOrdersWorkspace } from '@/components/tenant/commerce-orders-workspace';
import { PageHeader } from '@/components/layout/page-header';
import { getAuthProfile } from '@/lib/auth/cookies';
import { Badge } from '@/components/ui/badge';

export default async function OrdersPage() {
  const profile = await getAuthProfile();
  const canManage = profile?.user.role === 'owner' || profile?.user.role === 'admin';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders & Payments"
        description="Multimodal conversational commerce, AI bank transfer slip audits, and 1-click dispatch."
        actions={<Badge variant={canManage ? 'default' : 'neutral'}>{canManage ? 'Administrator' : 'Read only'}</Badge>}
      />
      <CommerceOrdersWorkspace canManage={canManage} />
    </div>
  );
}
