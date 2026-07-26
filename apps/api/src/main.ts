import { assertDatabaseRoleIsRlsSafe } from '@ai-saas/shared';
import { app } from './app.js';
import { env } from './config/env.js';

async function startServer(): Promise<void> {
  await assertDatabaseRoleIsRlsSafe();

  app.listen(env.PORT, () => {
    console.log(`🚀 Node.js Backend API running on port ${env.PORT} [${env.NODE_ENV}]`);
    console.log(`🔗 Health Check: ${env.API_PUBLIC_URL}/health`);
  });
}

startServer().catch((error: Error) => {
  console.error('API startup failed:', error.message);
  process.exit(1);
});
