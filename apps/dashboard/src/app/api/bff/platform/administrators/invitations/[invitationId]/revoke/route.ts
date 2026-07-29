import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function POST(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  try {
    const { invitationId } = await params;
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/administrators/invitations/${encodeURIComponent(invitationId)}/revoke`, {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
