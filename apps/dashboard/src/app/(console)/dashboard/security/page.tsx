import { SecurityCenter } from '@/components/account/security-center';
import { PageHeader } from '@/components/layout/page-header';

export const metadata = { title: 'Account security' };

export default function SecurityPage() {
  return <div className="space-y-5"><PageHeader title="Account security" description="Manage password protection, multi-factor authentication, sessions, and account activity." /><SecurityCenter /></div>;
}
