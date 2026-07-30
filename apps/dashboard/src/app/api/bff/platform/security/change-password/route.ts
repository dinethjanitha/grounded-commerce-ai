import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';
import { clearPlatformCookies } from '@/lib/platform/cookies';

export async function POST(request: Request) {
  try {
    await authorizedPlatformRequest('/api/v1/platform/security/change-password', {
      method: 'POST', body: JSON.stringify(await request.json()), headers: forwardedRequestHeaders(request),
    });
    await clearPlatformCookies();
    return new Response(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}
