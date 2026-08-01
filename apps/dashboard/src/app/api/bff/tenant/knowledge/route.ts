import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const query = url.searchParams.toString();
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/knowledge${query ? `?${query}` : ''}`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    return Response.json(await authorizedBackendRequest('/api/v1/tenant/knowledge', { method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request) }), { status: 201 });
  } catch (error) { return errorResponse(error); }
}
