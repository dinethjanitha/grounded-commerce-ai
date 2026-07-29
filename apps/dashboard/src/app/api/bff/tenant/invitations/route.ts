import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { stripInvitationToken } from '@/lib/tenant/server';
import type { TenantInvitation } from '@/lib/tenant/client';

export async function GET(request: Request) {
  try {
    return Response.json(await authorizedBackendRequest('/api/v1/tenant/invitations', {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const result = await authorizedBackendRequest<{ invitation: TenantInvitation & { invitation_token?: string } }>('/api/v1/tenant/invitations', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    });
    return Response.json({ invitation: stripInvitationToken(result.invitation) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}
