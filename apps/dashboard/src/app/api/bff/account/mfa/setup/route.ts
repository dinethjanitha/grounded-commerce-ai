import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try { return Response.json(await authorizedBackendRequest('/api/v1/auth/mfa/setup', { method: 'POST', headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
