import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { SecurityConfigService } from 'src/configuration/security';

@Injectable()
export class SecurityGuard implements CanActivate {
  constructor(private readonly securityConfig: SecurityConfigService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Check if security is enabled
    if (!this.securityConfig.enabled) {
      return true; // Skip all security checks if disabled
    }

    const request = context.switchToHttp().getRequest();

    // Skip security checks for health endpoints
    if (request.url?.includes('/health') || request.url?.includes('/metrics')) {
      return true;
    }

    // Only check user agent (simple and effective)
    this.validateUserAgent(request);

    return true;
  }

  private validateUserAgent(request: any): void {
    const userAgent = request.headers['user-agent'];

    if (!userAgent) {
      throw new NotValidClientError({
        message: 'Missing User-Agent header',
        code: ErrorCodes.UNAUTHORIZED,
        context: { type: 'missing_user_agent' },
      });
    }

    // Check against blocked user agents from config
    const blockedUserAgents = this.securityConfig.blockedUserAgents;
    for (const blockedAgent of blockedUserAgents) {
      if (userAgent.toLowerCase().includes(blockedAgent.toLowerCase())) {
        throw new NotValidClientError({
          message: 'Unauthorized client detected',
          code: ErrorCodes.UNAUTHORIZED,
          context: {
            type: 'blocked_user_agent',
            userAgent: userAgent.substring(0, 100),
          },
        });
      }
    }
  }
}
