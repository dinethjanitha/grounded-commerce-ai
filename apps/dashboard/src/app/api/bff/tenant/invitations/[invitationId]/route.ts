import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function DELETE(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  try {
    const { invitationId } = await params;
    await authorizedBackendRequest(`/api/v1/tenant/invitations/${encodeURIComponent(invitationId)}`, {
      method: 'DELETE', headers: forwardedRequestHeaders(request),
    });
    return new Response(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}
