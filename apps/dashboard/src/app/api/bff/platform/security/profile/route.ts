import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function GET(request: Request) {
  try { return Response.json(await authorizedPlatformRequest('/api/v1/platform/security/profile', { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
