import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request, { params }: { params: Promise<{ importId: string }> }) {
  try {
    const { importId } = await params;
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/faq-imports/${encodeURIComponent(importId)}/publish`, {
      method: 'POST', headers: forwardedRequestHeaders(request),
    }));
  } catch (error) { return errorResponse(error); }
}
