import { BackendApiError, backendRequest } from './backend-client';
import { serverEnvironment } from '@/lib/env/server';
import { clearAuthCookies, getAccessToken, getRefreshToken, isJwtUsable, rotateTokenCookies } from '@/lib/auth/cookies';

interface TokenPair { access_token: string; refresh_token: string }

const refreshFlights = new Map<string, Promise<TokenPair>>();

async function rotate(refreshToken: string, headers?: HeadersInit) {
  let flight = refreshFlights.get(refreshToken);
  if (!flight) {
    flight = backendRequest<TokenPair>('/api/v1/auth/refresh', { method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }), headers });
    refreshFlights.set(refreshToken, flight);
    setTimeout(() => refreshFlights.delete(refreshToken), 2_000);
  }
  const pair = await flight;
  await rotateTokenCookies(pair.access_token, pair.refresh_token);
  return pair.access_token;
}

async function resolveAccessToken(forceRefresh = false, headers?: HeadersInit) {
  const accessToken = await getAccessToken();
  if (!forceRefresh && isJwtUsable(accessToken)) return accessToken!;
  const refreshToken = await getRefreshToken();
  if (!refreshToken) throw new BackendApiError(401, 'Your session has expired.');
  try { return await rotate(refreshToken, headers); } catch (error) { await clearAuthCookies(); throw error; }
}

export async function authorizedBackendRequest<T>(path: string, init: RequestInit = {}) {
  let accessToken = await resolveAccessToken(false, init.headers);
  const send = () => backendRequest<T>(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${accessToken}` } });
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof BackendApiError) || error.status !== 401) throw error;
    accessToken = await resolveAccessToken(true, init.headers);
    return send();
  }
}

/** Authenticated passthrough for binary responses (private media, exports).
 * Mirrors JSON request token rotation without attempting to parse the body. */
export async function authorizedBackendRawRequest(path: string, init: RequestInit = {}) {
  let accessToken = await resolveAccessToken(false, init.headers);
  const send = () => fetch(new URL(path, serverEnvironment.API_INTERNAL_URL), {
    ...init,
    cache: 'no-store',
    headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
  });
  let response = await send();
  if (response.status === 401) {
    accessToken = await resolveAccessToken(true, init.headers);
    response = await send();
  }
  return response;
}
