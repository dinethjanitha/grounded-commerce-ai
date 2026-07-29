import { backendRequest, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearPlatformCookies, getPlatformRefreshToken } from '@/lib/platform/cookies';

export async function POST(request: Request) {
  const refreshToken = await getPlatformRefreshToken();
  try {
    if (refreshToken) {
      await backendRequest<void>('/api/v1/platform/auth/logout', {
        method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }), headers: forwardedRequestHeaders(request),
      });
    }
  } finally {
    await clearPlatformCookies();
  }
  return new Response(null, { status: 204 });
}
