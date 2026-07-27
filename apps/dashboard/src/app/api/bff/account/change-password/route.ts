import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { clearAuthCookies } from '@/lib/auth/cookies';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request) {
  try { const body = await request.json(); await authorizedBackendRequest('/api/v1/auth/change-password', { method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request) }); await clearAuthCookies(); return new Response(null, { status: 204 }); }
  catch (error) { return errorResponse(error); }
}
