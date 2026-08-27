import { WhatsAppConnectionsWorkspace } from '@/components/tenant/whatsapp-connections-workspace';
import { PageHeader } from '@/components/layout/page-header';
import { getAuthProfile } from '@/lib/auth/cookies';
import { Badge } from '@/components/ui/badge';

export default async function WhatsAppPage() {
  const profile = await getAuthProfile();
  const canManage = profile?.user.role === 'owner' || profile?.user.role === 'admin';
  return <div className="space-y-5"><PageHeader title="WhatsApp connections" description="Connect and manage the WhatsApp numbers that belong to this company." actions={<Badge variant={canManage ? 'default' : 'neutral'}>{canManage ? 'Administrator' : 'Read only'}</Badge>} /><WhatsAppConnectionsWorkspace canManage={canManage} /></div>;
}
