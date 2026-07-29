import { PlatformTenantDetailWorkspace } from '@/components/platform/platform-tenant-detail';

export const metadata = { title: 'Tenant details' };

export default async function PlatformTenantDetailPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params;
  return <PlatformTenantDetailWorkspace tenantId={tenantId} />;
}
