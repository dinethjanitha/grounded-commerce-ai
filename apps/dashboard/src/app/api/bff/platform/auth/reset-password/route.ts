import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try {
    await backendRequest<void>('/api/v1/platform/auth/reset-password', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    });
    return new Response(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}
