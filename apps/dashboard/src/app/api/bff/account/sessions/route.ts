import { errorResponse } from '@/lib/api/backend-client';
import { getBrowserSessions } from '@/lib/account/server-sessions';

export async function GET(request: Request) {
  try { return Response.json({ sessions: await getBrowserSessions(request) }); }
  catch (error) { return errorResponse(error); }
}
