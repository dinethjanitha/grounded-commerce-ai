import { z } from 'zod';

const serverEnvironmentSchema = z.object({
  API_INTERNAL_URL: z.url().default('http://127.0.0.1:4000'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export const serverEnvironment = serverEnvironmentSchema.parse({
  API_INTERNAL_URL: process.env.API_INTERNAL_URL,
  NODE_ENV: process.env.NODE_ENV,
});
