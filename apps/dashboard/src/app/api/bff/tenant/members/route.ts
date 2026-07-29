import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const source = new URL(request.url);
    const query = new URLSearchParams({
      page: source.searchParams.get('page') || '1',
      limit: source.searchParams.get('limit') || '20',
      search: source.searchParams.get('search') || '',
    });
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/members?${query}`, {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
