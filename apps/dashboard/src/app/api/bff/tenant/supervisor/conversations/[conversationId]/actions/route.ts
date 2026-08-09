import { authorizedBackendRequest } from '@/lib/api/authorized-backend';import { errorResponse,forwardedRequestHeaders } from '@/lib/api/backend-client';
type Context={params:Promise<{conversationId:string}>};
export async function POST(request:Request,{params}:Context){try{const{conversationId}=await params;return Response.json(await authorizedBackendRequest(`/api/v1/tenant/supervisor/conversations/${encodeURIComponent(conversationId)}/actions`,{method:'POST',body:JSON.stringify(await request.json()),headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
