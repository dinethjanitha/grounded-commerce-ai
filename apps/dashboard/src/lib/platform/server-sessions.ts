import { forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from './authorized-backend';
import { getPlatformRefreshSessionJti } from './cookies';
import type { PlatformSession } from './client';

interface BackendPlatformSession extends Omit<PlatformSession, 'is_current'> {
  jti: string;
}

export async function getBrowserPlatformSessions(request: Request): Promise<PlatformSession[]> {
  const result = await authorizedPlatformRequest<{ sessions: BackendPlatformSession[] }>('/api/v1/platform/security/sessions', {
    headers: forwardedRequestHeaders(request),
  });
  const currentJti = await getPlatformRefreshSessionJti();
  const currentUserAgent = request.headers.get('user-agent');

  return result.sessions.map(({ jti, ...session }) => {
    const isCurrent = jti === currentJti;
    return {
      ...session,
      is_current: isCurrent,
      user_agent: session.user_agent || (isCurrent ? currentUserAgent : null),
    };
  });
}
