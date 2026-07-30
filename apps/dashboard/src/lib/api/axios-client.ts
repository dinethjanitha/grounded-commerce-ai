import axios from 'axios';

export const dashboardApi = axios.create({
  baseURL: '/api/bff',
  timeout: 15_000,
  withCredentials: true,
  headers: { Accept: 'application/json' },
});

function cookieValue(name: string) {
  if (typeof document === 'undefined') return undefined;
  const prefix = `${name}=`;
  return document.cookie.split(';').map((value) => value.trim()).find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

dashboardApi.interceptors.request.use((config) => {
  const method = String(config.method || 'get').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const platform = String(config.url || '').startsWith('/platform/');
    const token = cookieValue(platform ? 'ai_saas_platform_csrf' : 'ai_saas_csrf');
    if (token) config.headers.set('X-CSRF-Token', decodeURIComponent(token));
  }
  return config;
});

dashboardApi.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && typeof window !== 'undefined') {
      const url = error.config?.url || '';
      if (url.startsWith('/account/')) window.location.assign('/login?reason=session-expired');
      if (url.startsWith('/platform/') && !url.startsWith('/platform/auth/login') && !url.startsWith('/platform/auth/verify-mfa')) {
        window.location.assign('/platform/login?reason=session-expired');
      }
    }
    return Promise.reject(error);
  },
);
