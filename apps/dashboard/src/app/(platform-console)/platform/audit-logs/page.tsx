import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { PlatformAuditDirectory } from '@/components/platform/platform-audit-directory';
import { getPlatformProfile } from '@/lib/platform/cookies';

export const metadata = { title: 'Platform audit log' };

export default async function PlatformAuditPage() {
  const profile = await getPlatformProfile();
  if (!profile || profile.admin.role === 'support') redirect('/platform/tenants');
  return <div className="space-y-5"><PageHeader eyebrow="Security and governance" title="Audit log" description="Review tenant and platform administrative activity with immutable state context." /><PlatformAuditDirectory /></div>;
}
