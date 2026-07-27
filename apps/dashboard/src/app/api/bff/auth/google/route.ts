import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { setAuthCookies } from '@/lib/auth/cookies';
import type { AuthResponse } from '@/lib/auth/types';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await backendRequest<AuthResponse>('/api/v1/auth/google', {
      method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request),
    });
    await setAuthCookies(result);
    return Response.json({ tenant: result.tenant, user: result.user });
  } catch (error) {
    return errorResponse(error);
  }
}
