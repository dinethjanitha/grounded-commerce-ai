import { PlatformAuthShell } from '@/components/platform/platform-auth-shell';

export default function PlatformAuthenticationLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <PlatformAuthShell>{children}</PlatformAuthShell>;
}
