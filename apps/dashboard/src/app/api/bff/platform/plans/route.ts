import { authorizedPlatformRequest } from '@/lib/platform/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request: Request) { try { return Response.json(await authorizedPlatformRequest('/api/v1/platform/plans', { headers: forwardedRequestHeaders(request) })); } catch (error) { return errorResponse(error); } }
export async function POST(request: Request) { try { return Response.json(await authorizedPlatformRequest('/api/v1/platform/plans', { method: 'POST', body: await request.text(), headers: { ...forwardedRequestHeaders(request), 'Content-Type': request.headers.get('content-type') || 'application/json' } })); } catch (error) { return errorResponse(error); } }
