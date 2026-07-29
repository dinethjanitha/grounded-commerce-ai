import axios from 'axios';

export const dashboardApi = axios.create({
  baseURL: '/api/bff',
  timeout: 15_000,
  withCredentials: true,
  headers: { Accept: 'application/json' },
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
