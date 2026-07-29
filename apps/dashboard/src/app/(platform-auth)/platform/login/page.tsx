import { redirect } from 'next/navigation';
import { PlatformLoginForm } from '@/components/platform/platform-login-form';
import { getPlatformProfile, getPlatformRefreshToken } from '@/lib/platform/cookies';

export const metadata = { title: 'Platform sign in' };

export default async function PlatformLoginPage() {
  const [profile, refreshToken] = await Promise.all([getPlatformProfile(), getPlatformRefreshToken()]);
  if (profile && refreshToken) redirect('/platform');
  return <PlatformLoginForm />;
}
