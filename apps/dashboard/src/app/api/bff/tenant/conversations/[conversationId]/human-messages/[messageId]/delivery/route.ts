import { authorizedBackendRequest } from '@/lib/api/authorized-backend';import { errorResponse,forwardedRequestHeaders } from '@/lib/api/backend-client';
type Context={params:Promise<{conversationId:string;messageId:string}>};
export async function GET(request:Request,{params}:Context){try{const{conversationId,messageId}=await params;return Response.json(await authorizedBackendRequest(`/api/v1/tenant/conversations/${encodeURIComponent(conversationId)}/human-messages/${encodeURIComponent(messageId)}/delivery`,{headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
