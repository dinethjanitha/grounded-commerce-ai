import type { TenantInvitation } from './client';

interface BackendInvitation extends TenantInvitation {
  invitation_token?: string;
}

export function stripInvitationToken(invitation: BackendInvitation): TenantInvitation {
  const safeInvitation = { ...invitation };
  delete safeInvitation.invitation_token;
  return safeInvitation;
}
