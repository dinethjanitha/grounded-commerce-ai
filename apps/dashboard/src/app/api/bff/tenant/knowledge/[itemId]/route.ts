import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  try { const { itemId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/knowledge/${encodeURIComponent(itemId)}`, { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  try { const { itemId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/knowledge/${encodeURIComponent(itemId)}`, { method: 'PATCH', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
