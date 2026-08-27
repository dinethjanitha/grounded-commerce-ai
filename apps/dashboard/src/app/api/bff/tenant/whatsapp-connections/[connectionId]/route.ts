import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function PATCH(request: Request, { params }: { params: Promise<{ connectionId: string }> }) {
  try { const { connectionId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/whatsapp-connections/${encodeURIComponent(connectionId)}`, { method: 'PATCH', body: await request.text(), headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
