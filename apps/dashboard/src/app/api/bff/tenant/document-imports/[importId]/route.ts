import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request: Request, { params }: { params: Promise<{ importId: string }> }) {
  try { const { importId } = await params; const query = new URL(request.url).searchParams.toString(); return Response.json(await authorizedBackendRequest(`/api/v1/tenant/document-imports/${encodeURIComponent(importId)}${query ? `?${query}` : ''}`, { headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
