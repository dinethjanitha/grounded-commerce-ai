import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request, { params }: { params: Promise<{ queueId: string }> }) {
  try {
    const { queueId } = await params;
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/conversation-queues/${encodeURIComponent(queueId)}/routing-diagnostics`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}
