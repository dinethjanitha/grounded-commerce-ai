import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';

const allowed=new Set(['overview','sla','queues','agents','containment','costs','health']);
export async function GET(request:Request,{params}:{params:Promise<{section:string}>}){try{const {section}=await params;if(!allowed.has(section))return Response.json({error:'Endpoint not found.'},{status:404});const source=new URL(request.url);return Response.json(await authorizedBackendRequest(`/api/v1/tenant/operational-analytics/${section}?${source.searchParams.toString()}`,{headers:forwardedRequestHeaders(request)}));}catch(error){return errorResponse(error);}}
