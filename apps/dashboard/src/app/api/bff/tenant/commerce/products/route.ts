import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    return Response.json(
      await authorizedBackendRequest(`/api/v1/tenant/commerce/products${url.search}`, {
        headers: forwardedRequestHeaders(request),
      })
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    return Response.json(
      await authorizedBackendRequest('/api/v1/tenant/commerce/products', {
        method: 'POST',
        body: await request.text(),
        headers: forwardedRequestHeaders(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
