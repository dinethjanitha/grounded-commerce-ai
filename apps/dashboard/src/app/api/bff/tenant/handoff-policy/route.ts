import { NextRequest } from 'next/server';
import { authorizedBackendRequest } from '@/lib/api/authorized-backend';
import { errorResponse, forwardedRequestHeaders } from '@/lib/api/backend-client';
export async function GET(request:Request){try{return Response.json(await authorizedBackendRequest('/api/v1/tenant/handoff-policy',{headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
export async function PATCH(request:NextRequest){try{return Response.json(await authorizedBackendRequest('/api/v1/tenant/handoff-policy',{method:'PATCH',body:JSON.stringify(await request.json()),headers:forwardedRequestHeaders(request)}));}catch(e){return errorResponse(e);}}
