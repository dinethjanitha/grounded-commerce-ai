import { NextRequest, NextResponse } from 'next/server';

const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function proxy(request: NextRequest) {
  if (!unsafeMethods.has(request.method)) return NextResponse.next();

  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  const browserRequest = Boolean(origin || fetchSite);
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Cross-origin request was rejected.' }, { status: 403 });
  }
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) {
    return NextResponse.json({ error: 'Cross-site request was rejected.' }, { status: 403 });
  }

  if (browserRequest) {
    const platform = request.nextUrl.pathname.startsWith('/api/bff/platform/');
    const cookieName = platform ? 'ai_saas_platform_csrf' : 'ai_saas_csrf';
    const cookieToken = request.cookies.get(cookieName)?.value;
    const authenticated = platform
      ? Boolean(request.cookies.get('ai_saas_platform_access') || request.cookies.get('ai_saas_platform_refresh'))
      : Boolean(request.cookies.get('ai_saas_access') || request.cookies.get('ai_saas_refresh'));
    if ((authenticated || cookieToken) && (!cookieToken || request.headers.get('x-csrf-token') !== cookieToken)) {
      return NextResponse.json({ error: 'CSRF validation failed.' }, { status: 403 });
    }
  }

  return NextResponse.next();
}

export const config = { matcher: '/api/bff/:path*' };
