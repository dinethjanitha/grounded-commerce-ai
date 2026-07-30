import { PlatformResetPasswordForm } from '@/components/platform/platform-reset-password-form';

export const metadata = { title: 'Reset platform password' };

export default async function PlatformResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <PlatformResetPasswordForm token={token} />;
}
