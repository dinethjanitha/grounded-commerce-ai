import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { PlatformProfile, PlatformTokenPair } from './types';

export const platformCookieNames = {
  access: 'ai_saas_platform_access',
  refresh: 'ai_saas_platform_refresh',
  profile: 'ai_saas_platform_profile',
  mfaChallenge: 'ai_saas_platform_mfa_challenge',
  csrf: 'ai_saas_platform_csrf',
} as const;

const secure = process.env.NODE_ENV === 'production';
const baseOptions = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
const csrfOptions = { httpOnly: false, secure, sameSite: 'strict' as const, path: '/' };

function ensureCsrfCookie(store: Awaited<ReturnType<typeof cookies>>) {
  if (!store.get(platformCookieNames.csrf)?.value) {
    store.set(platformCookieNames.csrf, crypto.randomBytes(32).toString('base64url'), { ...csrfOptions, maxAge: 24 * 60 * 60 });
  }
}

function decodeJwtPayload(token: string) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function platformProfileFromToken(token: string): PlatformProfile | null {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.platformAdminId !== 'string' || typeof payload.email !== 'string' || !['superadmin', 'admin', 'support'].includes(String(payload.role))) return null;
  return { admin: { id: payload.platformAdminId, email: payload.email, role: payload.role as PlatformProfile['admin']['role'] } };
}

function encodeProfile(profile: PlatformProfile, refreshToken: string) {
  const payload = Buffer.from(JSON.stringify(profile), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', refreshToken).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function decodeProfile(value: string, refreshToken: string): PlatformProfile | null {
  try {
    const [payload, suppliedSignature] = value.split('.');
    if (!payload || !suppliedSignature) return null;
    const expected = crypto.createHmac('sha256', refreshToken).update(payload).digest();
    const supplied = Buffer.from(suppliedSignature, 'base64url');
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
    const profile = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as PlatformProfile;
    return ['superadmin', 'admin', 'support'].includes(profile.admin?.role) ? profile : null;
  } catch {
    return null;
  }
}

export async function setPlatformAuthCookies(tokens: PlatformTokenPair, profile: PlatformProfile) {
  const store = await cookies();
  store.set(platformCookieNames.access, tokens.access_token, { ...baseOptions, maxAge: 15 * 60 });
  store.set(platformCookieNames.refresh, tokens.refresh_token, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  store.set(platformCookieNames.profile, encodeProfile(profile, tokens.refresh_token), { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  ensureCsrfCookie(store);
  store.delete(platformCookieNames.mfaChallenge);
}

export async function rotatePlatformTokenCookies(tokens: PlatformTokenPair) {
  const store = await cookies();
  const previousRefresh = store.get(platformCookieNames.refresh)?.value;
  const encodedProfile = store.get(platformCookieNames.profile)?.value;
  const profile = previousRefresh && encodedProfile ? decodeProfile(encodedProfile, previousRefresh) : null;
  store.set(platformCookieNames.access, tokens.access_token, { ...baseOptions, maxAge: 15 * 60 });
  store.set(platformCookieNames.refresh, tokens.refresh_token, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  if (profile) store.set(platformCookieNames.profile, encodeProfile(profile, tokens.refresh_token), { ...baseOptions, maxAge: 7 * 24 * 60 * 60 });
  ensureCsrfCookie(store);
}

export async function setPlatformMfaChallengeCookie(challengeToken: string) {
  (await cookies()).set(platformCookieNames.mfaChallenge, challengeToken, { ...baseOptions, maxAge: 5 * 60 });
}

export async function clearPlatformCookies() {
  const store = await cookies();
  Object.values(platformCookieNames).forEach((name) => store.delete(name));
}

export async function getPlatformAccessToken() {
  return (await cookies()).get(platformCookieNames.access)?.value;
}

export async function getPlatformRefreshToken() {
  return (await cookies()).get(platformCookieNames.refresh)?.value;
}

export async function getPlatformRefreshSessionJti() {
  const token = await getPlatformRefreshToken();
  if (!token) return null;
  const payload = decodeJwtPayload(token);
  return typeof payload?.jti === 'string' ? payload.jti : null;
}

export async function getPlatformMfaChallengeToken() {
  return (await cookies()).get(platformCookieNames.mfaChallenge)?.value;
}

export async function getPlatformProfile() {
  const store = await cookies();
  const encoded = store.get(platformCookieNames.profile)?.value;
  const refreshToken = store.get(platformCookieNames.refresh)?.value;
  return encoded && refreshToken ? decodeProfile(encoded, refreshToken) : null;
}

export function isPlatformJwtUsable(token: string | undefined, clockSkewSeconds = 15) {
  if (!token) return false;
  const payload = decodeJwtPayload(token);
  return typeof payload?.exp === 'number' && payload.exp > Math.floor(Date.now() / 1000) + clockSkewSeconds;
}
