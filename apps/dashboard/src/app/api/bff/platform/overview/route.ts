import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try { return Response.json(await authorizedPlatformRequest('/api/v1/platform/overview', { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
