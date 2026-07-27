import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { getMfaChallengeToken, setAuthCookies } from '@/lib/auth/cookies';
import type { AuthResponse } from '@/lib/auth/types';

export async function POST(request: Request) {
  try {
    const challengeToken = await getMfaChallengeToken();
    if (!challengeToken) return Response.json({ error: 'The MFA challenge has expired. Sign in again.' }, { status: 401 });
    const body = await request.json() as { code?: string };
    const result = await backendRequest<AuthResponse>('/api/v1/auth/mfa/verify-login', {
      method: 'POST', body: JSON.stringify({ challenge_token: challengeToken, code: body.code }), headers: forwardedRequestHeaders(request),
    });
    await setAuthCookies(result);
    return Response.json({ tenant: result.tenant, user: result.user });
  } catch (error) {
    return errorResponse(error);
  }
}
