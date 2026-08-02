import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function PATCH(request: Request, { params }: { params: Promise<{ importId: string; pairId: string }> }) {
  try { const { importId, pairId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/faq-imports/${encodeURIComponent(importId)}/pairs/${encodeURIComponent(pairId)}/decision`, { method: 'PATCH', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
