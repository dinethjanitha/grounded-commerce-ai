import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function POST(request: Request, { params }: { params: Promise<{ importId: string }> }) {
  try { const { importId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/document-imports/${encodeURIComponent(importId)}/confirm`, { method: 'POST', headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
