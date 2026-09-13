import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(
      await authorizedBackendRequest(`/api/v1/tenant/commerce/bank-accounts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: forwardedRequestHeaders(request),
      })
    );
  } catch (error) {
    return errorResponse(error);
  }
}
