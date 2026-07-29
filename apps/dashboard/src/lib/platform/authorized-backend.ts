import { BackendApiError, backendRequest } from '@/lib/api/backend-client';
import {
  clearPlatformCookies, getPlatformAccessToken, getPlatformRefreshToken,
  isPlatformJwtUsable, rotatePlatformTokenCookies,
} from './cookies';
import type { PlatformTokenPair } from './types';

const refreshFlights = new Map<string, Promise<PlatformTokenPair>>();

async function rotate(refreshToken: string, headers?: HeadersInit) {
  let flight = refreshFlights.get(refreshToken);
  if (!flight) {
    flight = backendRequest<PlatformTokenPair>('/api/v1/platform/auth/refresh', {
      method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }), headers,
    });
    refreshFlights.set(refreshToken, flight);
    setTimeout(() => refreshFlights.delete(refreshToken), 2_000);
  }
  const tokens = await flight;
  await rotatePlatformTokenCookies(tokens);
  return tokens.access_token;
}

async function resolveAccessToken(forceRefresh = false, headers?: HeadersInit) {
  const accessToken = await getPlatformAccessToken();
  if (!forceRefresh && isPlatformJwtUsable(accessToken)) return accessToken!;
  const refreshToken = await getPlatformRefreshToken();
  if (!refreshToken) throw new BackendApiError(401, 'Your platform session has expired.');
  try {
    return await rotate(refreshToken, headers);
  } catch (error) {
    await clearPlatformCookies();
    throw error;
  }
}

export async function authorizedPlatformRequest<T>(path: string, init: RequestInit = {}) {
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
