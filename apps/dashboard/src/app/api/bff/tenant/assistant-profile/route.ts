import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse,forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request:Request){try{return Response.json(await authorizedBackendRequest('/api/v1/tenant/assistant-profile',{headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
export async function PATCH(request:Request){try{return Response.json(await authorizedBackendRequest('/api/v1/tenant/assistant-profile',{method:'PATCH',body:JSON.stringify(await request.json()),headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
