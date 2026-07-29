import { backendRequest } from '@/lib/api/backend-client';
import {
  clearPlatformCookies, getPlatformAccessToken, getPlatformProfile, getPlatformRefreshToken,
  isPlatformJwtUsable, rotatePlatformTokenCookies,
} from '@/lib/platform/cookies';
import type { PlatformTokenPair } from '@/lib/platform/types';

export async function GET() {
  const profile = await getPlatformProfile();
  const accessToken = await getPlatformAccessToken();
  if (profile && isPlatformJwtUsable(accessToken)) return Response.json(profile);

  const refreshToken = await getPlatformRefreshToken();
  if (!profile || !refreshToken) {
    await clearPlatformCookies();
    return Response.json({ error: 'No active platform session was found.' }, { status: 401 });
  }

  try {
    const tokens = await backendRequest<PlatformTokenPair>('/api/v1/platform/auth/refresh', {
      method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }),
    });
    await rotatePlatformTokenCookies(tokens);
    return Response.json(profile);
  } catch {
    await clearPlatformCookies();
    return Response.json({ error: 'Your platform session has expired.' }, { status: 401 });
  }
}
