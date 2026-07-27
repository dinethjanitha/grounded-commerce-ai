import { backendRequest, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearAuthCookies, getRefreshToken } from '@/lib/auth/cookies';

export async function POST(request: Request) {
  const refreshToken = await getRefreshToken();
  try {
    if (refreshToken) {
      await backendRequest<void>('/api/v1/auth/logout', {
        method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }), headers: forwardedRequestHeaders(request),
      });
    }
  } finally {
    await clearAuthCookies();
  }
  return new Response(null, { status: 204 });
}
