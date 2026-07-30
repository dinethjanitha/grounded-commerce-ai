import { errorResponse } from '@/lib/api/backend-client';
import { getBrowserPlatformSessions } from '@/lib/platform/server-sessions';

export async function GET(request: Request) {
  try { return Response.json({ sessions: await getBrowserPlatformSessions(request) }); }
  catch (error) { return errorResponse(error); }
}
