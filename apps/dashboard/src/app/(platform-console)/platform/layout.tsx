import { redirect } from 'next/navigation';
import { PlatformShell } from '@/components/platform/platform-shell';
import { getPlatformAccessToken, getPlatformProfile, getPlatformRefreshToken } from '@/lib/platform/cookies';

export default async function PlatformLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [accessToken, refreshToken, profile] = await Promise.all([
    getPlatformAccessToken(), getPlatformRefreshToken(), getPlatformProfile(),
  ]);
  if ((!accessToken && !refreshToken) || !profile) redirect('/platform/login');
  return <PlatformShell profile={profile}>{children}</PlatformShell>;
}
