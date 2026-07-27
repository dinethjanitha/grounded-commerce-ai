import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { forwardedRequestHeaders } from '@/lib/api/backend-client';
import { getRefreshSessionJti } from '@/lib/auth/cookies';
import type { AccountSession } from './client';

interface BackendAccountSession extends Omit<AccountSession, 'is_current'> {
  jti: string;
}

export async function getBrowserSessions(request: Request): Promise<AccountSession[]> {
  const result = await authorizedBackendRequest<{ sessions: BackendAccountSession[] }>('/api/v1/auth/sessions', {
    headers: forwardedRequestHeaders(request),
  });
  const currentJti = await getRefreshSessionJti();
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
