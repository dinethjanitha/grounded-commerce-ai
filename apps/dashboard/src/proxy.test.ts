import { NextRequest } from 'next/server';
import { proxy } from './proxy';

function platformMutation(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:3000/api/bff/platform/security/logout-all', {
    method: 'POST', headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin', ...headers },
  });
}

describe('BFF request protection', () => {
  it('rejects cross-origin mutations', async () => {
    const request = new NextRequest('http://localhost:3000/api/bff/platform/auth/login', {
      method: 'POST', headers: { origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site' },
    });
    const response = proxy(request);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'Cross-origin request was rejected.' });
  });

  it('requires a matching CSRF token for an authenticated platform session', () => {
    const missing = platformMutation({ cookie: 'ai_saas_platform_refresh=refresh-token' });
    expect(proxy(missing).status).toBe(403);

    const matching = platformMutation({
      cookie: 'ai_saas_platform_refresh=refresh-token; ai_saas_platform_csrf=csrf-token',
      'x-csrf-token': 'csrf-token',
    });
    expect(proxy(matching).status).toBe(200);
  });

  it('allows same-origin public recovery before a CSRF cookie exists', () => {
    const request = new NextRequest('http://localhost:3000/api/bff/platform/auth/forgot-password', {
      method: 'POST', headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
    });
    expect(proxy(request).status).toBe(200);
  });
});
