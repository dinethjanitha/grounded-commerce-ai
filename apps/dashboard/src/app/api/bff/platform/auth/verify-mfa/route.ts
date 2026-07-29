import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import {
  clearPlatformCookies, getPlatformMfaChallengeToken, platformProfileFromToken, setPlatformAuthCookies,
} from '@/lib/platform/cookies';
import type { PlatformTokenPair } from '@/lib/platform/types';

export async function POST(request: Request) {
  try {
    const challengeToken = await getPlatformMfaChallengeToken();
    if (!challengeToken) return Response.json({ error: 'The platform MFA challenge has expired. Sign in again.' }, { status: 401 });
    const body = await request.json() as { code?: string };
    const tokens = await backendRequest<PlatformTokenPair>('/api/v1/platform/auth/verify-mfa', {
      method: 'POST', body: JSON.stringify({ challenge_token: challengeToken, code: body.code }), headers: forwardedRequestHeaders(request),
    });
    const profile = platformProfileFromToken(tokens.access_token);
    if (!profile) {
      await backendRequest<void>('/api/v1/platform/auth/logout', {
        method: 'POST', body: JSON.stringify({ refresh_token: tokens.refresh_token }), headers: forwardedRequestHeaders(request),
      }).catch(() => undefined);
      await clearPlatformCookies();
      return Response.json({ error: 'Platform administrator access is required.' }, { status: 403 });
    }
    await setPlatformAuthCookies(tokens, profile);
    return Response.json(profile);
  } catch (error) {
    return errorResponse(error);
  }
}
