import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(
      await authorizedBackendRequest(`/api/v1/tenant/commerce/orders/${encodeURIComponent(id)}/approve-payment`, {
        method: 'POST',
        body: await request.text(),
        headers: forwardedRequestHeaders(request),
      })
    );
  } catch (error) {
    return errorResponse(error);
  }
}
