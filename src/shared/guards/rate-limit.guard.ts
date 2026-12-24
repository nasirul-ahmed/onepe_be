import { CacheService } from '@modules/cache/cache.service';
import { MonitoringService } from '@monitoring';
import { CanActivate, ExecutionContext, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { ServerError } from '@shared/errors/server/server.error';
import type { FastifyRequest } from 'fastify';

// Rate limit metadata key
export const RATE_LIMIT_KEY = 'rateLimit';

// Rate limit configuration interface
export interface RateLimitConfig {
  ttl: number; // Time window in seconds
  limit: number; // Max requests per window
  message?: string;
  /**
   * Name of a body field folded into the counter key (e.g. 'phone' on the OTP routes). Unauthenticated
   * routes would otherwise only be limited per IP, which does nothing to stop one host from walking
   * through many phone numbers.
   */
  bodyKey?: string;
  /** Key on the client IP even for a signed-in caller or when bodyKey is set (a second, per-IP counter). */
  byIp?: boolean;
}

// Decorator for rate limiting. Several configs = several independent counters (e.g. per email AND per IP); all must pass.
export const RateLimit = (...configs: RateLimitConfig[]) => SetMetadata(RATE_LIMIT_KEY, configs);

/**
 * Counts one request and returns the new count plus the window's remaining TTL in ms. INCR and the
 * first PEXPIRE must happen together: a get-then-set pair lets N concurrent requests all read the same
 * count and all pass, and an INCR whose PEXPIRE is lost leaves a counter that never resets.
 */
const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('PTTL', KEYS[1]) }
`;

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cacheService: CacheService,
    private readonly monitor: MonitoringService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const configs = this.reflector.getAllAndOverride<RateLimitConfig[] | RateLimitConfig>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!configs) return true; // No rate limit configured

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    // Route pattern (e.g. /orders/:id), so one limit covers every id; falls back to the URL path.
    const route = request.routeOptions?.url ?? request.url?.split('?')[0];
    for (const config of Array.isArray(configs) ? configs : [configs]) {
      await this.consume(`rate_limit:${route}:${this.getIdentifier(request, config)}`, config);
    }
    return true;
  }

  private async consume(key: string, rateLimitConfig: RateLimitConfig): Promise<void> {
    let count: number;
    let ttlMs: number;

    try {
      const [rawCount, rawTtl] = (await this.cacheService.redis.eval(
        INCREMENT_SCRIPT,
        1,
        key,
        String(rateLimitConfig.ttl * 1000),
      )) as [number, number];

      count = Number(rawCount);
      ttlMs = Number(rawTtl);
    } catch (error) {
      // Fail closed. These limits only guard OTP, login and payment routes, and those already depend on
      // Redis for session lookups — if Redis is down the request cannot be served safely anyway.
      this.monitor.error('Rate limit check failed, rejecting request', { context: RateLimitGuard.name, error });

      // ServerError deliberately surfaces as a generic 500 and keeps the real message internal, so a
      // caller is not told which dependency is down.
      throw new ServerError({
        message: 'Rate limit backend unavailable',
        code: ErrorCodes.SERVICE_UNAVAILABLE,
        context: RateLimitGuard.name,
      });
    }

    if (count > rateLimitConfig.limit) {
      throw new NotValidClientError({
        message: rateLimitConfig.message || 'Too Many Requests',
        code: ErrorCodes.MAX_TIMEOUT,
        httpCode: HttpStatus.TOO_MANY_REQUESTS,
        // `context` on these errors is only a log label (it is coerced to a string); anything the
        // caller should see goes in `public`.
        context: RateLimitGuard.name,
        public: {
          limit: rateLimitConfig.limit,
          retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
        },
      });
    }
  }

  private getIdentifier(request: FastifyRequest, config: RateLimitConfig): string {
    if (config.byIp) return `ip:${request.ip ?? 'unknown'}`;

    const userId = request.user?.id;
    if (userId) {
      return `user:${userId}`;
    }

    // Deliberately not combined with the IP: a per-(ip, phone) counter lets an attacker who rotates
    // source addresses send unlimited OTPs to one victim's number. Keying on the subject alone caps
    // the number itself, which is what protects the account (and the SMS bill).
    if (config.bodyKey) {
      const body = request.body as Record<string, unknown> | undefined;
      const value = body?.[config.bodyKey];

      if (typeof value === 'string' || typeof value === 'number') {
        // Normalised, so "Admin@X.com" and "admin@x.com" share one counter. Phone numbers are unaffected.
        return `${config.bodyKey}:${String(value).trim().toLowerCase()}`;
      }
    }

    // `request.ip` only. `x-forwarded-for` is client-controlled (no trustProxy is configured), so
    // reading it lets a caller reset their own counter on every request.
    return `ip:${request.ip ?? 'unknown'}`;
  }
}
