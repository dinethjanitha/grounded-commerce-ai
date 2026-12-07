import { z } from 'zod';

const portSchema = z.coerce.number().int().min(1).max(65535);
const booleanSchema = z.preprocess((value) => {
  if (typeof value === 'string') {
    if (value.toLowerCase() === 'true') return true;
    if (value.toLowerCase() === 'false') return false;
  }
  return value;
}, z.boolean());

function connectionUrl(name: string, protocols: string[]) {
  return z.string().url(`${name} must be a valid URL`).refine(
    (value) => protocols.includes(new URL(value).protocol),
    `${name} must use one of these protocols: ${protocols.join(', ')}`
  );
}

/**
 * Zod Environment Schema
 * Validates required secrets on startup and throws a descriptive error if missing.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: portSchema.default(4000),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  RAG_URL: connectionUrl('RAG_URL', ['http:', 'https:']).default('http://localhost:8000'),
  RAG_INTERNAL_API_KEY: z.string().min(32).optional(),

  // PostgreSQL Config
  POSTGRES_HOST: z.string().min(1),
  POSTGRES_PORT: portSchema,
  POSTGRES_DB: z.string().min(1),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),
  DATABASE_URL: connectionUrl('DATABASE_URL', ['postgresql:', 'postgres:']),

  // Qdrant Config
  QDRANT_HOST: z.string().min(1),
  QDRANT_PORT: portSchema,
  QDRANT_URL: connectionUrl('QDRANT_URL', ['http:', 'https:']),
  QDRANT_API_KEY: z.string().min(16, 'QDRANT_API_KEY must be at least 16 characters long'),

  EMBEDDING_PROVIDER: z.enum(['voyage', 'deterministic']).default('voyage'),
  EMBEDDING_MODEL: z.string().min(1).default('voyage-4-lite'),
  EMBEDDING_DIMENSION: z.coerce.number().int().min(1).max(8192).default(1024),
  VOYAGE_API_KEY: z.string().optional(),

  GENERATION_PROVIDER: z.enum(['openrouter', 'deterministic']).default('openrouter'),
  AGENT_RUNTIME: z.enum(['legacy', 'langgraph']).default('legacy'),
  // v2 shadowing is deliberately independent from AGENT_RUNTIME. It never
  // changes the customer-facing executor and is disabled unless sampled.
  AGENT_RUNTIME_SHADOW_ENABLED: booleanSchema.default(false),
  AGENT_RUNTIME_SHADOW_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),
  OPENROUTER_BASE_URL: connectionUrl('OPENROUTER_BASE_URL', ['http:', 'https:']).default('https://openrouter.ai/api/v1'),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_PRIMARY_MODEL: z.string().min(1).default('google/gemini-2.5-flash'),
  OPENROUTER_COMPLEX_MODEL: z.string().min(1).default('google/gemini-2.5-pro'),
  OPENROUTER_FALLBACK_MODEL: z.string().min(1).default('google/gemini-2.5-flash-lite'),
  OPENROUTER_APP_NAME: z.string().trim().min(1).max(100).default('Triple W Labs AI SaaS'),
  OPENROUTER_SITE_URL: z.string().url().optional().or(z.literal('')),
  GENERATION_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(120).default(30),
  GENERATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  GENERATION_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(100).max(4000).default(1200),

  // Redis Config
  REDIS_HOST: z.string().min(1),
  REDIS_PORT: portSchema,
  REDIS_PASSWORD: z.string().min(16, 'REDIS_PASSWORD must be at least 16 characters long'),
  REDIS_URL: connectionUrl('REDIS_URL', ['redis:', 'rediss:']),

  // Auth Config
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  JWT_ISSUER: z.string().min(1).default('ai-customer-service-saas'),
  JWT_AUDIENCE: z.string().min(1).default('ai-saas-api'),
  CORS_ORIGINS: z.string().min(1).default('http://localhost:3000,http://localhost:5173'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  PLATFORM_JWT_SECRET: z.string().min(32).optional(),
  PLATFORM_JWT_REFRESH_SECRET: z.string().min(32).optional(),
  PLATFORM_JWT_ISSUER: z.string().min(1).default('ai-customer-service-saas-platform'),
  PLATFORM_JWT_AUDIENCE: z.string().min(1).default('ai-saas-platform-api'),
  PLATFORM_JWT_EXPIRES_IN: z.string().default('10m'),
  PLATFORM_JWT_REFRESH_EXPIRES_IN: z.string().default('1d'),
  REQUIRE_EMAIL_VERIFICATION: booleanSchema.default(false),
  MFA_ENCRYPTION_KEY: z.string().min(32).optional(),
  CONVERSATION_ENCRYPTION_KEY: z.string().min(32).optional(),
  CONVERSATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  CONVERSATION_CONTEXT_MAX_TOKENS: z.coerce.number().int().min(256).max(20_000).default(4000),
  CONVERSATION_RECENT_TURNS: z.coerce.number().int().min(8).max(12).default(10),
  CONVERSATION_CACHE_TTL_SECONDS: z.coerce.number().int().min(30).max(86400).default(900),
  CONVERSATION_GENERATION_STALE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  CONVERSATION_PURGE_WORKER_ENABLED: booleanSchema.default(true),
  CONVERSATION_PURGE_POLL_SECONDS: z.coerce.number().int().min(10).max(86400).default(300),
  CONVERSATION_PURGE_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(100),
  ROUTING_WORKER_ENABLED: booleanSchema.default(true),
  ROUTING_POLL_SECONDS: z.coerce.number().int().min(5).max(3600).default(15),
  ROUTING_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
  MODULE5_LIFECYCLE_WORKER_ENABLED: booleanSchema.default(true),
  MODULE5_LIFECYCLE_POLL_SECONDS: z.coerce.number().int().min(5).max(3600).default(15),
  MODULE5_LIFECYCLE_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().email().default('noreply@example.com'),
  APP_WEB_URL: z.string().url().default('http://localhost:3000'),

  // AI Provider Keys
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  COHERE_API_KEY: z.string().optional(),

  // Meta WhatsApp Config
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_APP_SECRET_PREVIOUS: z.string().optional().or(z.literal('')),
  WHATSAPP_APP_SECRET_PREVIOUS_EXPIRES_AT: z.string().datetime({ offset: true }).optional().or(z.literal('')),
  WHATSAPP_WEBHOOK_DEDUPE_TTL_SECONDS: z.coerce.number().int().min(60).max(604800).default(86400),
  WHATSAPP_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v22.0'),
  WHATSAPP_API_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  S3_ENDPOINT: z.string().url().optional().or(z.literal('')),
  S3_BUCKET_NAME: z.string().min(3).default('saas-knowledge-uploads'),
  S3_ACCESS_KEY_ID: z.string().optional().or(z.literal('')),
  S3_SECRET_ACCESS_KEY: z.string().optional().or(z.literal('')),
  S3_REGION: z.string().min(1).default('us-east-1'),
}).superRefine((value, context) => {
  if (value.NODE_ENV === 'production' && !value.MFA_ENCRYPTION_KEY) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['MFA_ENCRYPTION_KEY'], message: 'MFA_ENCRYPTION_KEY is required in production' });
  }
  if (value.NODE_ENV === 'production' && !value.CONVERSATION_ENCRYPTION_KEY) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['CONVERSATION_ENCRYPTION_KEY'], message: 'CONVERSATION_ENCRYPTION_KEY is required in production' });
  }
  if (value.NODE_ENV === 'production' && value.EMBEDDING_PROVIDER === 'voyage' && !value.VOYAGE_API_KEY) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['VOYAGE_API_KEY'], message: 'VOYAGE_API_KEY is required for Voyage embeddings in production' });
  }
  if (value.NODE_ENV === 'production' && value.GENERATION_PROVIDER === 'openrouter' && !value.OPENROUTER_API_KEY) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['OPENROUTER_API_KEY'], message: 'OPENROUTER_API_KEY is required for OpenRouter generation in production' });
  }
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates environment variables against envSchema.
 * Crashes startup immediately with a clear error report if missing required keys.
 */
export function validateEnv(processEnv: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(processEnv);

  if (!result.success) {
    console.error('❌ FATAL: Invalid Environment Configuration:');
    console.error(JSON.stringify(result.error.format(), null, 2));
    throw new Error('Invalid environment configuration. Application boot aborted.');
  }

  return result.data;
}
