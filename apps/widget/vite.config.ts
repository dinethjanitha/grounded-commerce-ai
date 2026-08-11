import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'WIDGET_');
  const apiOrigin = env.WIDGET_API_ORIGIN || 'https://api.example.com';
  if (!/^https:\/\//.test(apiOrigin) && !(mode !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(apiOrigin))) {
    throw new Error('WIDGET_API_ORIGIN must be HTTPS (or loopback outside production).');
  }
  return {
    define: { __WIDGET_API_ORIGIN__: JSON.stringify(apiOrigin), __WIDGET_DEV_OVERRIDE__: JSON.stringify(mode !== 'production' && env.WIDGET_ALLOW_API_OVERRIDE === 'true') },
    build: { lib: { entry: 'src/widget.ts', name: 'TripleWChatWidget', formats: ['iife'], fileName: () => 'widget.js' }, minify: 'esbuild', sourcemap: mode !== 'production', target: 'es2020', cssCodeSplit: false, emptyOutDir: true },
    test: { environment: 'jsdom' },
  };
});
