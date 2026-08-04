import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const source = new URL(request.url);
    const query = new URLSearchParams();
    for (const key of ['from', 'to']) { const value = source.searchParams.get(key); if (value) query.set(key, value); }
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/usage/summary?${query}`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}
