import { backendRequest, errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import type { AuthProfile } from '@/lib/auth/types';

interface RegistrationResponse extends AuthProfile {
  email_verification: { already_verified?: boolean; sent?: boolean; verification_token?: string };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await backendRequest<RegistrationResponse>('/api/v1/auth/register', {
      method: 'POST', body: JSON.stringify(body), headers: forwardedRequestHeaders(request),
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
