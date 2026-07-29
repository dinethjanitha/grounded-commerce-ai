import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function PATCH(request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  try {
    const { memberId } = await params;
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/members/${encodeURIComponent(memberId)}`, {
      method: 'PATCH', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  try {
    const { memberId } = await params;
    await authorizedBackendRequest(`/api/v1/tenant/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE', headers: forwardedRequestHeaders(request),
    });
    return new Response(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}
