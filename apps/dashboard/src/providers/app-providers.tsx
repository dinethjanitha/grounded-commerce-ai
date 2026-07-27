'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { useState } from 'react';
import { Toaster } from 'sonner';
import { publicEnvironment } from '@/lib/env/public';

export function AppProviders({ children }: Readonly<{ children: React.ReactNode }>) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false }, mutations: { retry: 0 } } }));
  const application = <QueryClientProvider client={queryClient}>{children}<Toaster richColors closeButton /></QueryClientProvider>;
  return publicEnvironment.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    ? <GoogleOAuthProvider clientId={publicEnvironment.NEXT_PUBLIC_GOOGLE_CLIENT_ID}>{application}</GoogleOAuthProvider>
    : application;
}
