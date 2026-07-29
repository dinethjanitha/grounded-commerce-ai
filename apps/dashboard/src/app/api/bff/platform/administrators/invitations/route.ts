import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function POST(request: Request) {
  try {
    return Response.json(await authorizedPlatformRequest('/api/v1/platform/administrators/invitations', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }), { status: 201 });
  } catch (error) { return errorResponse(error); }
}
