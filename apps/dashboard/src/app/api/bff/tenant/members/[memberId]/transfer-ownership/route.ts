import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearAuthCookies } from '@/lib/auth/cookies';

export async function POST(request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  try {
    const { memberId } = await params;
    await authorizedBackendRequest(`/api/v1/tenant/members/${encodeURIComponent(memberId)}/transfer-ownership`, {
      method: 'POST', headers: forwardedRequestHeaders(request),
    });
    await clearAuthCookies();
    return Response.json({ authentication_required: true });
  } catch (error) { return errorResponse(error); }
}
