import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { PlatformAdministratorDirectory } from '@/components/platform/platform-administrator-directory';
import { getPlatformProfile } from '@/lib/platform/cookies';

export const metadata = { title: 'Platform administrators' };

export default async function PlatformAdministratorsPage() {
  const profile = await getPlatformProfile();
  if (!profile || profile.admin.role !== 'superadmin') redirect('/platform');
  return <div className="space-y-5"><PageHeader eyebrow="Access governance" title="Platform administrators" description="Control staff roles, account state, enrollment, and authenticator recovery." /><PlatformAdministratorDirectory profile={profile} /></div>;
}
