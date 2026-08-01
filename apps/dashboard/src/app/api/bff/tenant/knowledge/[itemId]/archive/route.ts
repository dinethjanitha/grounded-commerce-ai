import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  try { const { itemId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/knowledge/${encodeURIComponent(itemId)}/archive`, { method: 'POST', headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
