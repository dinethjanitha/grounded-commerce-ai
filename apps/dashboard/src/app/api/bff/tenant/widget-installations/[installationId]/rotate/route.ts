import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function POST(request:Request,{params}:{params:Promise<{installationId:string}>}){try{const{id}= {id:(await params).installationId};return Response.json(await authorizedBackendRequest(`/api/v1/tenant/widget-installations/${encodeURIComponent(id)}/rotate`,{method:'POST',body:'{}',headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
