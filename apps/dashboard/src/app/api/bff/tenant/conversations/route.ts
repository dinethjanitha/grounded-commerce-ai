import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse,forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request:Request){try{const query=new URL(request.url).searchParams.toString();return Response.json(await authorizedBackendRequest(`/api/v1/tenant/conversations${query?`?${query}`:''}`,{headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
export async function POST(request:Request){try{return Response.json(await authorizedBackendRequest('/api/v1/tenant/conversations',{method:'POST',body:JSON.stringify(await request.json()),headers:forwardedRequestHeaders(request)}),{status:201});}catch(e){return errorResponse(e);}}
