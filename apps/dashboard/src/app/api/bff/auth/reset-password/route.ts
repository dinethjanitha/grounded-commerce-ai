import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    await backendRequest<void>('/api/v1/auth/reset-password', { method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request) });
    return new Response(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}
