import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try { return Response.json(await authorizedBackendRequest('/api/v1/tenant/assistant-behavior', { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}

export async function PUT(request: Request) {
  try { return Response.json(await authorizedBackendRequest('/api/v1/tenant/assistant-behavior', { method: 'PUT', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
