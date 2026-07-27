import { VerifyEmailCard } from '@/components/auth/verify-email-card';

export const metadata = { title: 'Verify email' };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <VerifyEmailCard token={token} />;
}
