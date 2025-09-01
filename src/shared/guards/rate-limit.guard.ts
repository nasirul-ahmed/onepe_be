import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { SecurityConfigService } from 'src/configuration/security';
import { CacheService } from 'src/modules/cache/cache.service';

// Rate limit metadata key
export const RATE_LIMIT_KEY = 'rateLimit';

// Rate limit configuration interface
export interface RateLimitConfig {
  ttl: number; // Time window in seconds
  limit: number; // Max requests per window
  message?: string;
}

// Decorator for rate limiting
export const RateLimit = (config: RateLimitConfig) => SetMetadata(RATE_LIMIT_KEY, config);

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cacheService: CacheService,
    private readonly securityConfig: SecurityConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Check if security is enabled
    if (!this.securityConfig.enabled) {
      return true; // Skip rate limiting if security is disabled
    }

    const rateLimitConfig = this.reflector.getAllAndOverride<RateLimitConfig>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!rateLimitConfig) {
      return true; // No rate limit configured
    }

    const request = context.switchToHttp().getRequest();
    const identifier = this.getIdentifier(request);
    const key = `rate_limit:${identifier}:${request.route?.path || request.url}`;

    // Get current count from cache
    const current = await this.cacheService.getCache<{ count: number; resetTime: number }>(key);
    const now = Date.now();

    if (!current) {
      // First request
      await this.cacheService.setCache({
        key,
        data: { count: 1, resetTime: now + rateLimitConfig.ttl * 1000 },
        expire: rateLimitConfig.ttl,
      });
      return true;
    }

    if (now > current.resetTime) {
      // Window has reset
      await this.cacheService.setCache({
        key,
        data: { count: 1, resetTime: now + rateLimitConfig.ttl * 1000 },
        expire: rateLimitConfig.ttl,
      });
      return true;
    }

    if (current.count >= rateLimitConfig.limit) {
      throw new NotValidClientError({
        message: rateLimitConfig.message || 'Too Many Requests',
        code: ErrorCodes.MAX_TIMEOUT,
        context: {
          limit: rateLimitConfig.limit,
          resetTime: current.resetTime,
          identifier,
        },
      });
    }

    // Increment counter
    await this.cacheService.setCache({
      key,
      data: { count: current.count + 1, resetTime: current.resetTime },
      expire: Math.ceil((current.resetTime - now) / 1000),
    });

    return true;
  }

  private getIdentifier(request: any): string {
    // Use user ID if authenticated, otherwise use IP
    const userId = request.authUser?.id;
    if (userId) {
      return `user:${userId}`;
    }

    // Get IP address
    const ip =
      request.headers['x-forwarded-for'] ||
      request.connection.remoteAddress ||
      request.socket.remoteAddress ||
      request.connection.socket?.remoteAddress ||
      'unknown';

    return `ip:${ip}`;
  }
}
