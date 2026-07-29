import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get('token') || '';
    return Response.json(await backendRequest(`/api/v1/platform/auth/invitations?${new URLSearchParams({ token })}`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    return Response.json(await backendRequest('/api/v1/platform/auth/invitations/accept', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }), { status: 201 });
  } catch (error) { return errorResponse(error); }
}
