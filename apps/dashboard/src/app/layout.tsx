import type { Metadata } from 'next';
import { AppProviders } from '@/providers/app-providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'AI SaaS Console', template: '%s | AI SaaS Console' },
  description: 'Tenant and platform administration for the AI customer service SaaS.',
};

const themeScript = `(() => { try { const saved = localStorage.getItem('dashboard-theme'); const theme = saved === 'dark' || saved === 'light' ? saved : 'dark'; document.documentElement.dataset.theme = theme; document.documentElement.style.colorScheme = theme; } catch {} })();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body suppressHydrationWarning><AppProviders>{children}</AppProviders></body>
    </html>
  );
}
