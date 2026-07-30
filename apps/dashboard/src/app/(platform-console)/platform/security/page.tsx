import { PageHeader } from '@/components/layout/page-header';
import { PlatformSecurityCenter } from '@/components/platform/platform-security-center';

export const metadata = { title: 'Platform security' };

export default function PlatformSecurityPage() {
  return <div className="space-y-5"><PageHeader eyebrow="Identity protection" title="Platform security" description="Manage your password, administrator sessions, and security activity." /><PlatformSecurityCenter /></div>;
}
