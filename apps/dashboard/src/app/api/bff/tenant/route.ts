import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
import { updateTenantProfileCookie } from '@/lib/auth/cookies';
import type { TenantProfile } from '@/lib/tenant/client';

export async function GET(request: Request) {
  try {
    return Response.json(await authorizedBackendRequest('/api/v1/tenant', {
      headers: forwardedRequestHeaders(request),
    }));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const result = await authorizedBackendRequest<{ tenant: TenantProfile }>('/api/v1/tenant', {
      method: 'PATCH', body: JSON.stringify(body), headers: forwardedRequestHeaders(request),
    });
    const { id, name, domain, vertical, plan_tier, custom_branding, status } = result.tenant;
    await updateTenantProfileCookie({ id, name, domain, vertical, plan_tier, custom_branding, status });
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
