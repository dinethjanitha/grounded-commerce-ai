import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    return Response.json(await backendRequest('/api/v1/tenant/invitations/accept', {
      method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request),
    }), { status: 201 });
  } catch (error) { return errorResponse(error); }
}
