import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function PATCH(request: Request) {
  try { return Response.json(await authorizedBackendRequest('/api/v1/tenant/usage/budget', { method: 'PATCH', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
