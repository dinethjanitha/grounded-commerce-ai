import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const query = new URLSearchParams({
      page: url.searchParams.get('page') || '1',
      limit: url.searchParams.get('limit') || '20',
      search: url.searchParams.get('search') || '',
    });
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/administrators?${query}`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}
