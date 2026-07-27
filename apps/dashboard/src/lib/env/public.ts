import { z } from 'zod';

const publicEnvironmentSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default('AI SaaS Console'),
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: z.string().optional(),
});

export const publicEnvironment = publicEnvironmentSchema.parse({
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
});
