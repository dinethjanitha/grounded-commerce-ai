import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function PUT(request: Request, { params }: { params: Promise<{ installationId: string }> }) {
  try {
    const { installationId } = await params;
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/widget-installations/${encodeURIComponent(installationId)}/lead-capture`, {
      method: 'PUT',
      body: await request.text(),
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) {
    return errorResponse(error);
  }
}
