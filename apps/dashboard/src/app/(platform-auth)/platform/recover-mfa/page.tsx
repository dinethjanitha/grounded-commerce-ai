import { PlatformEnrollmentForm } from '@/components/platform/platform-enrollment-form';

export const metadata = { title: 'Recover platform MFA' };

export default async function PlatformMfaRecoveryPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams;
  return <PlatformEnrollmentForm token={params.token || ''} mode="mfa-recovery" />;
}
