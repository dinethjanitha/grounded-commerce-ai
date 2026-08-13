import { AppShell } from '@/components/layout/app-shell';
import { redirect } from 'next/navigation';
import { getAccessToken, getAuthProfile, getRefreshToken } from '@/lib/auth/cookies';
import type { TenantRole } from '@/lib/tenant/client';

export default async function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [accessToken, refreshToken, profile] = await Promise.all([getAccessToken(), getRefreshToken(), getAuthProfile()]);
  if ((!accessToken && !refreshToken) || !profile) redirect('/login');
  return <AppShell tenantName={profile.tenant.name} user={{ name: profile.user.full_name, email: profile.user.email, role: profile.user.role as TenantRole }}>{children}</AppShell>;
}
