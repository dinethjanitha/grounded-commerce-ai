import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get('token') || '';
    return Response.json(await backendRequest(`/api/v1/platform/auth/mfa-reset?${new URLSearchParams({ token })}`, { headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    return Response.json(await backendRequest('/api/v1/platform/auth/mfa-reset', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
