import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await backendRequest<{ accepted: true; verification_token?: string }>('/api/v1/auth/resend-verification', { method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request) });
    return Response.json(result, { status: 202 });
  } catch (error) { return errorResponse(error); }
}
