import { ShieldCheck } from 'lucide-react';
import { redirect } from 'next/navigation';
import { ApiKeyWorkspace } from '@/components/tenant/api-key-workspace';
import { PageHeader } from '@/components/layout/page-header';
import { getAuthProfile } from '@/lib/auth/cookies';

export const metadata = { title: 'API keys' };

export default async function ApiKeysPage() {
  const profile = await getAuthProfile();
  if (!profile) redirect('/login');
  const canManage = profile.user.role === 'owner' || profile.user.role === 'admin';
  return <div className="space-y-5"><PageHeader eyebrow="Workspace security" title="API keys" description="Issue scoped credentials, monitor usage, and revoke integration access." />{canManage ? <ApiKeyWorkspace /> : <div className="rounded-lg border bg-surface p-6"><ShieldCheck className="size-8 text-warning" /><h2 className="mt-4 text-base font-semibold">Administrative access required</h2><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">Only company owners and administrators can manage workspace API keys.</p></div>}</div>;
}
