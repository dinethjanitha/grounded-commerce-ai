import { authorizedBackendRequest } from '@/lib/api/authorized-backend';import { errorResponse,forwardedRequestHeaders } from '@/lib/api/backend-client';
type Context={params:Promise<{conversationId:string}>};
export async function POST(request:Request,{params}:Context){try{const{conversationId}=await params;return Response.json(await authorizedBackendRequest(`/api/v1/tenant/conversations/${encodeURIComponent(conversationId)}/human-messages`,{method:'POST',body:JSON.stringify(await request.json()),headers:forwardedRequestHeaders(request)}),{status:201});}catch(e){return errorResponse(e);}}
