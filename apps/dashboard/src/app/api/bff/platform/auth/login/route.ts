import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearPlatformCookies, setPlatformMfaChallengeCookie } from '@/lib/platform/cookies';
import type { PlatformMfaChallengeResponse } from '@/lib/platform/types';

export async function POST(request: Request) {
  try {
    const result = await backendRequest<PlatformMfaChallengeResponse>('/api/v1/platform/auth/login', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    });
    if (!result.mfa_required || !result.challenge_token) return Response.json({ error: 'Platform MFA is required.' }, { status: 502 });
    await clearPlatformCookies();
    await setPlatformMfaChallengeCookie(result.challenge_token);
    return Response.json({ mfa_required: true });
  } catch (error) {
    return errorResponse(error);
  }
}
