import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(
      await authorizedBackendRequest(`/api/v1/tenant/commerce/products/${encodeURIComponent(id)}`, {
        headers: forwardedRequestHeaders(request),
      })
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(
      await authorizedBackendRequest(`/api/v1/tenant/commerce/products/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: await request.text(),
        headers: forwardedRequestHeaders(request),
      })
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await authorizedBackendRequest(`/api/v1/tenant/commerce/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: forwardedRequestHeaders(request),
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
