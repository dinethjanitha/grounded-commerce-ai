import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearAuthCookies } from '@/lib/auth/cookies';

export async function DELETE(request: Request) {
  try { const body = await request.json(); await authorizedBackendRequest('/api/v1/auth/mfa', { method: 'DELETE', body: JSON.stringify(body), headers: forwardedRequestHeaders(request) }); await clearAuthCookies(); return new Response(null, { status: 204 }); }
  catch (error) { return errorResponse(error); }
}
