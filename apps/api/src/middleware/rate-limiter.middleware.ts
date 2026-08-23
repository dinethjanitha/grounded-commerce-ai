import crypto from 'node:crypto';
import { NextFunction, Response } from 'express';
import Redis from 'ioredis';
import { env } from '../config/env.js';
import { AuthenticatedRequest } from './auth.middleware.js';

const WINDOW_MS = 60_000;

const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local member = ARGV[3]
local limit = tonumber(ARGV[4])

redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
redis.call('ZADD', key, now, member)
local count = redis.call('ZCARD', key)
redis.call('PEXPIRE', key, window)

local retry_after = 0
if count > limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  if oldest[2] then
    retry_after = math.max(1, math.ceil((tonumber(oldest[2]) + window - now) / 1000))
  end
end

return { count, retry_after }
`;

let redisClient: Redis | null = null;

function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      connectTimeout: 2_000,
    });
    redisClient.on('error', (error) => {
      console.error('Rate limiter Redis error:', error.message);
    });
  }
  return redisClient;
}

interface RateLimitOptions {
  key: (req: AuthenticatedRequest) => string;
  limit: (req: AuthenticatedRequest) => number;
  message: string;
}

function createRateLimiter(options: RateLimitOptions) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const limit = options.limit(req);
    const now = Date.now();
    const key = `ratelimit:${options.key(req)}`;
    const member = `${now}:${crypto.randomUUID()}`;

    try {
      const result = await getRedisClient().eval(
        SLIDING_WINDOW_SCRIPT,
        1,
        key,
        now,
        WINDOW_MS,
        member,
        limit
      ) as [number, number];
      const requestCount = Number(result[0]);
      const retryAfter = Number(result[1]);
      const remaining = Math.max(0, limit - requestCount);

      res.setHeader('RateLimit-Limit', limit);
      res.setHeader('RateLimit-Remaining', remaining);
      res.setHeader('RateLimit-Reset', Math.ceil((now + WINDOW_MS) / 1000));
      res.setHeader('X-RateLimit-Limit', limit);
      res.setHeader('X-RateLimit-Remaining', remaining);

      if (requestCount > limit) {
        res.setHeader('Retry-After', retryAfter);
        res.status(429).json({
          error: 'Too Many Requests',
          message: options.message,
          retry_after_seconds: retryAfter,
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Rate limiter unavailable:', (error as Error).message);
      res.status(503).json({ error: 'Request protection service is temporarily unavailable.' });
    }
  };
}

export const publicAuthRateLimiter = createRateLimiter({
  key: (req) => `public-auth:${req.ip || 'unknown'}`,
  limit: () => 20,
  message: 'Too many authentication attempts. Please try again later.',
});

function privacyBucket(value: unknown) {
  return crypto.createHash('sha256').update(String(value || 'missing')).digest('hex').slice(0, 20);
}

export const publicWidgetConfigRateLimiter = createRateLimiter({
  key: (req) => `public-widget:config:key:${privacyBucket(req.query.key)}:origin:${privacyBucket(req.header('Origin'))}:network:${privacyBucket(req.ip)}`,
  limit: () => 60,
  message: 'Widget is unavailable.',
});

export const publicWidgetSessionRateLimiter = createRateLimiter({
  key: (req) => `public-widget:session:key:${privacyBucket(req.body?.widget_key)}:origin:${privacyBucket(req.header('Origin'))}:network:${privacyBucket(req.ip)}`,
  limit: () => 20,
  message: 'Widget is unavailable.',
});

export const publicWidgetLeadRateLimiter = createRateLimiter({
  key: (req) => `public-widget:lead:session:${privacyBucket((req as any).widgetSession?.sessionId)}:network:${privacyBucket(req.ip)}`,
  limit: () => 20,
  message: 'Contact capture is temporarily unavailable.',
});

export const publicWhatsAppWebhookRateLimiter = createRateLimiter({
  key: (req) => `public-whatsapp:webhook:network:${privacyBucket(req.ip)}`,
  limit: () => 30,
  message: 'Webhook verification is temporarily rate limited.',
});

export const platformAuthRateLimiter = createRateLimiter({
  key: (req) => `platform-auth:${req.ip || 'unknown'}`,
  limit: () => 10,
  message: 'Too many platform authentication attempts. Please try again later.',
});

export const tenantRateLimiter = createRateLimiter({
  key: (req) => `tenant:${req.tenantId || 'missing'}:user:${req.user?.userId || req.apiKey?.apiKeyId || 'unknown'}:ip:${req.ip || 'unknown'}`,
  limit: (req) => req.requestsPerMinute || (req.planTier === 'enterprise' ? 600 : req.planTier === 'pro' ? 300 : 60),
  message: 'Tenant request limit exceeded for the current subscription plan.',
});

export async function closeRateLimiterRedis(): Promise<void> {
  if (redisClient) {
    redisClient.disconnect();
    redisClient = null;
  }
}
