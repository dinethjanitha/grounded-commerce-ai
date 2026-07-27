import { serverEnvironment } from '@/lib/env/server';
import type { ApiErrorBody } from '@/lib/auth/types';

export class BackendApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly details?: unknown) {
    super(message);
    this.name = 'BackendApiError';
  }
}

export async function backendRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = new URL(path, serverEnvironment.API_INTERNAL_URL);
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...init.headers },
  });

  if (response.status === 204) return undefined as T;

  const body = await response.json().catch(() => null) as ApiErrorBody | T | null;
  if (!response.ok) {
    const errorBody = body as ApiErrorBody | null;
    throw new BackendApiError(response.status, errorBody?.error || 'The API request failed.', errorBody?.details);
  }
  return body as T;
}

export function errorResponse(error: unknown) {
  if (error instanceof BackendApiError) {
    return Response.json({ error: error.message, details: error.details }, { status: error.status });
  }
  return Response.json({ error: 'The authentication service is unavailable.' }, { status: 503 });
}

export function forwardedRequestHeaders(request: Request) {
  const headers: Record<string, string> = {};
  const userAgent = request.headers.get('user-agent');
  const requestId = request.headers.get('x-request-id');
  if (userAgent) headers['User-Agent'] = userAgent;
  if (requestId) headers['X-Request-ID'] = requestId;
  return headers;
}
