import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { clearAuthCookies } from '@/lib/auth/cookies';

export async function POST(request: Request) {
  try { await authorizedBackendRequest('/api/v1/auth/logout-all', { method: 'POST', headers: forwardedRequestHeaders(request) }); await clearAuthCookies(); return new Response(null, { status: 204 }); }
  catch (error) { return errorResponse(error); }
}
