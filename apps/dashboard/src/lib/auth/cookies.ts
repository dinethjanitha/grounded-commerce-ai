import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { AuthProfile, AuthResponse } from './types';

export const authCookieNames = {
  access: 'ai_saas_access',
  refresh: 'ai_saas_refresh',
  profile: 'ai_saas_profile',
  mfaChallenge: 'ai_saas_mfa_challenge',
  csrf: 'ai_saas_csrf',
} as const;

const secure = process.env.NODE_ENV === 'production';
const baseOptions = { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
const csrfOptions = { httpOnly: false, secure, sameSite: 'lax' as const, path: '/' };

function ensureCsrfCookie(store: Awaited<ReturnType<typeof cookies>>) {
  if (!store.get(authCookieNames.csrf)?.value) {
    store.set(authCookieNames.csrf, crypto.randomBytes(32).toString('base64url'), { ...csrfOptions, maxAge: 7 * 24 * 60 * 60 });
  }
}

function encodeProfile(profile: AuthProfile, refreshToken: string) {
  const payload = Buffer.from(JSON.stringify(profile), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', refreshToken).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function decodeProfile(value: string, refreshToken: string): AuthProfile | null {
  try {
    const [payload, suppliedSignature] = value.split('.');
    if (!payload || !suppliedSignature) return null;
    const expectedSignature = crypto.createHmac('sha256', refreshToken).update(payload).digest();
    const supplied = Buffer.from(suppliedSignature, 'base64url');
    if (expectedSignature.length !== supplied.length || !crypto.timingSafeEqual(expectedSignature, supplied)) return null;
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AuthProfile;
  } catch {
    return null;
  }
}

export async function setAuthCookies(result: AuthResponse) {
  const store = await cookies();
  store.set(authCookieNames.access, result.access_token, { ...baseOptions, maxAge: 15 * 60 });
  store.set(authCookieNames.refresh, result.refresh_token, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  store.set(authCookieNames.profile, encodeProfile({ tenant: result.tenant, user: result.user }, result.refresh_token), { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  ensureCsrfCookie(store);
  store.delete(authCookieNames.mfaChallenge);
}

export async function rotateTokenCookies(accessToken: string, refreshToken: string) {
  const store = await cookies();
  const oldRefreshToken = store.get(authCookieNames.refresh)?.value;
  const encodedProfile = store.get(authCookieNames.profile)?.value;
  const profile = oldRefreshToken && encodedProfile ? decodeProfile(encodedProfile, oldRefreshToken) : null;
  store.set(authCookieNames.access, accessToken, { ...baseOptions, maxAge: 15 * 60 });
  store.set(authCookieNames.refresh, refreshToken, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  if (profile) store.set(authCookieNames.profile, encodeProfile(profile, refreshToken), { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  ensureCsrfCookie(store);
}

export async function setMfaChallengeCookie(challengeToken: string) {
  const store = await cookies();
  store.set(authCookieNames.mfaChallenge, challengeToken, { ...baseOptions, maxAge: 5 * 60 });
}

export async function clearAuthCookies() {
  const store = await cookies();
  Object.values(authCookieNames).forEach((name) => store.delete(name));
}

export async function getAccessToken() {
  return (await cookies()).get(authCookieNames.access)?.value;
}

export async function getRefreshToken() {
  return (await cookies()).get(authCookieNames.refresh)?.value;
}

export async function getRefreshSessionJti() {
  const token = await getRefreshToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { jti?: unknown };
    return typeof payload.jti === 'string' ? payload.jti : null;
  } catch {
    return null;
  }
}

export async function getMfaChallengeToken() {
  return (await cookies()).get(authCookieNames.mfaChallenge)?.value;
}

export async function getAuthProfile() {
  const store = await cookies();
  const encoded = store.get(authCookieNames.profile)?.value;
  const refreshToken = store.get(authCookieNames.refresh)?.value;
  return encoded && refreshToken ? decodeProfile(encoded, refreshToken) : null;
}

export async function updateTenantProfileCookie(tenant: AuthProfile['tenant']) {
  const store = await cookies();
  const refreshToken = store.get(authCookieNames.refresh)?.value;
  const encoded = store.get(authCookieNames.profile)?.value;
  const profile = refreshToken && encoded ? decodeProfile(encoded, refreshToken) : null;
  if (!refreshToken || !profile) return;
  store.set(authCookieNames.profile, encodeProfile({ ...profile, tenant }, refreshToken), {
    ...baseOptions, maxAge: 7 * 24 * 60 * 60,
  });
}

export function isJwtUsable(token: string | undefined, clockSkewSeconds = 15) {
  if (!token) return false;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp > Math.floor(Date.now() / 1000) + clockSkewSeconds;
  } catch {
    return false;
  }
}
