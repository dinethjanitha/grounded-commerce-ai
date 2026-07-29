import { PageHeader } from '@/components/layout/page-header';
import { PlatformTenantDirectory } from '@/components/platform/platform-tenant-directory';

export const metadata = { title: 'Platform tenants' };

export default function PlatformTenantsPage() {
  return <div className="space-y-5"><PageHeader eyebrow="Platform operations" title="Tenants" description="Search every registered company and inspect its subscription and access state." /><PlatformTenantDirectory /></div>;
}
