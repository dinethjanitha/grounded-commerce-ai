import { InvitationAcceptanceForm } from '@/components/tenant/invitation-acceptance-form';

export const metadata = { title: 'Accept workspace invitation' };

export default async function AcceptInvitationPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams;
  return <InvitationAcceptanceForm token={params.token || ''} />;
}
