import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const days = new URL(request.url).searchParams.get('days') || '7';
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/dashboard/overview?days=${encodeURIComponent(days)}`, {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
