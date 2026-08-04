import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    return Response.json(await authorizedBackendRequest('/api/v1/tenant/assistant/respond', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: { ...forwardedRequestHeaders(request), 'X-Request-ID': request.headers.get('x-request-id') || crypto.randomUUID() },
    }), { headers: { 'X-Request-ID': request.headers.get('x-request-id') || crypto.randomUUID() } });
  } catch (error) { return errorResponse(error); }
}
