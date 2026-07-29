import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';

export async function POST(request: Request, { params }: { params: Promise<{ adminId: string }> }) {
  try {
    const { adminId } = await params;
    return Response.json(await authorizedPlatformRequest(`/api/v1/platform/administrators/${encodeURIComponent(adminId)}/mfa-reset`, {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
