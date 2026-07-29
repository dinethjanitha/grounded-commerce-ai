import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { stripInvitationToken } from '@/lib/tenant/server';
import type { TenantInvitation } from '@/lib/tenant/client';

export async function POST(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  try {
    const { invitationId } = await params;
    const result = await authorizedBackendRequest<{ invitation: TenantInvitation & { invitation_token?: string } }>(`/api/v1/tenant/invitations/${encodeURIComponent(invitationId)}/resend`, {
      method: 'POST', headers: forwardedRequestHeaders(request),
    });
    return Response.json({ invitation: stripInvitationToken(result.invitation) });
  } catch (error) { return errorResponse(error); }
}
