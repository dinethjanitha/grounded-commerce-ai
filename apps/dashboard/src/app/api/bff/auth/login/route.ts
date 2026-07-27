import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { setAuthCookies, setMfaChallengeCookie } from '@/lib/auth/cookies';
import { isMfaChallenge, type AuthResponse, type MfaChallengeResponse } from '@/lib/auth/types';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await backendRequest<AuthResponse | MfaChallengeResponse>('/api/v1/auth/login', {
      method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request),
    });
    if (isMfaChallenge(result)) {
      await setMfaChallengeCookie(result.challenge_token);
      return Response.json({ mfa_required: true });
    }
    await setAuthCookies(result);
    return Response.json({ tenant: result.tenant, user: result.user });
  } catch (error) {
    return errorResponse(error);
  }
}
