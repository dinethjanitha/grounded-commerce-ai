import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request, { params }: { params: Promise<{ connectionId: string }> }) {
  try { const { connectionId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/whatsapp-connections/${encodeURIComponent(connectionId)}/disconnect`, { method: 'POST', body: '{}', headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
