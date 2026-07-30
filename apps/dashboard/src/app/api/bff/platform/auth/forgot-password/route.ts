import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    const result = await backendRequest<{ accepted: true; reset_token?: string }>('/api/v1/platform/auth/forgot-password', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    });
    return Response.json(result, { status: 202 });
  } catch (error) { return errorResponse(error); }
}
