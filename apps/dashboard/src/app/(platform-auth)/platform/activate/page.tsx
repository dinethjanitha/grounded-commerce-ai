import { PlatformEnrollmentForm } from '@/components/platform/platform-enrollment-form';

export const metadata = { title: 'Activate platform account' };

export default async function PlatformActivationPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams;
  return <PlatformEnrollmentForm token={params.token || ''} mode="activation" />;
}
