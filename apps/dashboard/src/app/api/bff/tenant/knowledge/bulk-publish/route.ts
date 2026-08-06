import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    return Response.json(await authorizedBackendRequest('/api/v1/tenant/knowledge/bulk-publish', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
