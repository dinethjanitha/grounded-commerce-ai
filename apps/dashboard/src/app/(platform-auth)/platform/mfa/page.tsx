import { redirect } from 'next/navigation';
import { PlatformMfaForm } from '@/components/platform/platform-mfa-form';
import { getPlatformMfaChallengeToken } from '@/lib/platform/cookies';

export const metadata = { title: 'Verify platform access' };

export default async function PlatformMfaPage() {
  if (!(await getPlatformMfaChallengeToken())) redirect('/platform/login');
  return <PlatformMfaForm />;
}
