import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request: Request) {
  try { const source = new URL(request.url); return Response.json(await authorizedBackendRequest(`/api/v1/tenant/agents?${source.searchParams.toString()}`, { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
