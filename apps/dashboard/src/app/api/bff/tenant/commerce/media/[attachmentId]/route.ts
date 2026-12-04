import { authorizedBackendRawRequest, authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

export async function POST(request: Request, { params }: { params: Promise<{ attachmentId: string }> }) {
  try {
    const { attachmentId } = await params;
    return Response.json(await authorizedBackendRequest(`/api/v1/tenant/commerce/media/${encodeURIComponent(attachmentId)}/retry`, { method: 'POST', headers: forwardedRequestHeaders(request) }));
  } catch (error) { return errorResponse(error); }
}

export async function GET(request: Request, { params }: { params: Promise<{ attachmentId: string }> }) {
  try {
    const { attachmentId } = await params;
    const upstream = await authorizedBackendRawRequest(`/api/v1/tenant/commerce/media/${encodeURIComponent(attachmentId)}`, { headers: forwardedRequestHeaders(request) });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
        'Content-Length': upstream.headers.get('content-length') || '',
        'Content-Disposition': upstream.headers.get('content-disposition') || 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) { return errorResponse(error); }
}
