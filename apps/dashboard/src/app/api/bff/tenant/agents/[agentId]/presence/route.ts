import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function PATCH(request: Request, { params }: { params: Promise<{ agentId: string }> }) { try { const { agentId } = await params; return Response.json(await authorizedBackendRequest(`/api/v1/tenant/agents/${encodeURIComponent(agentId)}/presence`, { method: 'PATCH', body: await request.text(), headers: forwardedRequestHeaders(request) })); } catch (error) { return errorResponse(error); } }
