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
    if (axios.isAxiosError(error) && error.response?.status === 401 && error.config?.url?.startsWith('/account/') && typeof window !== 'undefined') {
      window.location.assign('/login?reason=session-expired');
    }
    return Promise.reject(error);
  },
);
