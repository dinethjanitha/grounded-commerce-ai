import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function POST(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  try { const { jobId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/document-import-jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', headers: forwardedRequestHeaders(request) })); }
  catch (error) { return errorResponse(error); }
}
