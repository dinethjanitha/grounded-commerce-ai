import { backendRequest } from '@/lib/api/backend-client';
import { clearAuthCookies, getAccessToken, getAuthProfile, getRefreshToken, isJwtUsable, rotateTokenCookies } from '@/lib/auth/cookies';

interface TokenPair { access_token: string; refresh_token: string }

export async function GET() {
  const profile = await getAuthProfile();
  const accessToken = await getAccessToken();
  if (profile && isJwtUsable(accessToken)) return Response.json(profile);

  const refreshToken = await getRefreshToken();
  if (!profile || !refreshToken) {
    await clearAuthCookies();
    return Response.json({ error: 'No active session was found.' }, { status: 401 });
  }

  try {
    const result = await backendRequest<TokenPair>('/api/v1/auth/refresh', {
      method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }),
    });
    await rotateTokenCookies(result.access_token, result.refresh_token);
    return Response.json(profile);
  } catch {
    await clearAuthCookies();
    return Response.json({ error: 'Your session has expired.' }, { status: 401 });
  }
}
