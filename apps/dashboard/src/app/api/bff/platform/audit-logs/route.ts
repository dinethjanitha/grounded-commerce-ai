import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const query = new URLSearchParams({
      tenant_id: requestUrl.searchParams.get('tenant_id') || '',
      actor_type: requestUrl.searchParams.get('actor_type') || '',
      action: requestUrl.searchParams.get('action') || '',
      search: requestUrl.searchParams.get('search') || '',
      page: requestUrl.searchParams.get('page') || '1',
      limit: requestUrl.searchParams.get('limit') || '10',
    });
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/audit-logs?${query}`, {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) {
    return errorResponse(error);
  }
}
