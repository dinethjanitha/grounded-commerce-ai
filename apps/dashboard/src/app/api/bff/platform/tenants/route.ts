import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const query = new URLSearchParams({
      page: requestUrl.searchParams.get('page') || '1',
      limit: requestUrl.searchParams.get('limit') || '20',
      search: requestUrl.searchParams.get('search') || '',
    });
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/tenants?${query}`, {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) {
    return errorResponse(error);
  }
}
