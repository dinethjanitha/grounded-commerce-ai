import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function GET(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  try {
    const { tenantId } = await params;
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/tenants/${encodeURIComponent(tenantId)}`, {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) {
    return errorResponse(error);
  }
}
