import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SecurityConfigService {
  constructor(private readonly configService: ConfigService) {}

  get enabled(): boolean {
    return this.configService.get<boolean>('security.enabled');
  }

  get rateLimitTtl(): number {
    return this.configService.get<number>('security.rateLimitTtl');
  }

  get globalRateLimitMax(): number {
    return this.configService.get<number>('security.globalRateLimitMax', 100); // Default 100 requests per TTL
  }

  get authRateLimitMax(): number {
    return this.configService.get<number>('security.authRateLimitMax');
  }

  get walletRateLimitMax(): number {
    return this.configService.get<number>('security.walletRateLimitMax');
  }

  get blockedUserAgents(): string[] {
    return this.configService.get<string[]>('security.blockedUserAgents');
  }
}
