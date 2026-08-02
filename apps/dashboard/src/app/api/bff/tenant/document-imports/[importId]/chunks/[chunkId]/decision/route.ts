import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function PATCH(request: Request, { params }: { params: Promise<{ importId: string; chunkId: string }> }) {
  try { const { importId, chunkId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/document-imports/${encodeURIComponent(importId)}/chunks/${encodeURIComponent(chunkId)}/decision`, { method: 'PATCH', headers: forwardedRequestHeaders(request), body: JSON.stringify(await request.json()) })); }
  catch (error) { return errorResponse(error); }
}
