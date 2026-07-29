'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { platformLogout } from '@/lib/platform/client';

export function PlatformLogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function logout() {
    setPending(true);
    try { await platformLogout(); } finally { router.replace('/platform/login'); router.refresh(); }
  }
  return <Button size="sm" variant="outline" disabled={pending} onClick={logout}><LogOut className="size-4" aria-hidden="true" /> Sign out</Button>;
}
