import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const source = new URL(request.url); const query = new URLSearchParams();
    for (const key of ['from', 'to', 'tenant_id']) { const value = source.searchParams.get(key); if (value) query.set(key, value); }
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/usage/summary?${query}`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}
