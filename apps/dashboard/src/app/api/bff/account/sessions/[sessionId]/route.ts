import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearAuthCookies } from '@/lib/auth/cookies';
import { getBrowserSessions } from '@/lib/account/server-sessions';

export async function DELETE(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params;
    const sessions = await getBrowserSessions(request);
    const currentSessionRevoked = sessions.some((session) => session.id === sessionId && session.is_current);
    await authorizedBackendRequest(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE', headers: forwardedRequestHeaders(request),
    });
    if (currentSessionRevoked) await clearAuthCookies();
    return Response.json({ current_session_revoked: currentSessionRevoked });
  }
  catch (error) { return errorResponse(error); }
}
