import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearAuthCookies, getRefreshToken, rotateTokenCookies } from '@/lib/auth/cookies';

interface TokenPair { access_token: string; refresh_token: string }

export async function POST(request: Request) {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) return Response.json({ error: 'No active session was found.' }, { status: 401 });
  try {
    const result = await backendRequest<TokenPair>('/api/v1/auth/refresh', {
      method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }), headers: forwardedRequestHeaders(request),
    });
    await rotateTokenCookies(result.access_token, result.refresh_token);
    return Response.json({ refreshed: true });
  } catch (error) {
    await clearAuthCookies();
    return errorResponse(error);
  }
}
