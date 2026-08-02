import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request: Request) {
  try { const query = new URL(request.url).searchParams.toString(); return Response.json(await authorizedBackendRequest(`/api/v1/tenant/catalog-imports${query ? `?${query}` : ''}`, { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
