import { PlatformTenantDetailWorkspace } from '@/components/platform/platform-tenant-detail';
import { getPlatformProfile } from '@/lib/platform/cookies';

export const metadata = { title: 'Tenant details' };

export default async function PlatformTenantDetailPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  const profile = await getPlatformProfile();
  return <PlatformTenantDetailWorkspace tenantId={tenantId} canOperate={profile?.admin.role !== 'support'} />;
}
