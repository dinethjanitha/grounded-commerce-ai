import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    return Response.json(await authorizedBackendRequest('/api/v1/tenant/entitlements', {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) {
    return errorResponse(error);
  }
}
