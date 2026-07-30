import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';
import { clearPlatformCookies } from '@/lib/platform/cookies';
import { getBrowserPlatformSessions } from '@/lib/platform/server-sessions';

export async function DELETE(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params;
    const sessions = await getBrowserPlatformSessions(request);
    const currentSessionRevoked = sessions.some((session) => session.id === sessionId && session.is_current);
    await authorizedPlatformRequest(`/api/v1/platform/security/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE', headers: forwardedRequestHeaders(request),
    });
    if (currentSessionRevoked) await clearPlatformCookies();
    return Response.json({ current_session_revoked: currentSessionRevoked });
  } catch (error) { return errorResponse(error); }
}
