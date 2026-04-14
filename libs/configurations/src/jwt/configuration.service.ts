import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Import and provide JWT configuration related classes.
 *
 * @module
 */
@Injectable()
export class JWTConfigService {
  constructor(private readonly configService: ConfigService) {}

  get secret(): string {
    return this.configService.get<string>('jwt.secret');
  }

  get refreshSecret(): string {
    return this.configService.get<string>('jwt.refreshSecret');
  }

  get validity(): string {
    return this.configService.get<string>('jwt.validity');
  }

  get refreshValidity(): string {
    return this.configService.get<string>('jwt.refreshValidity');
  }

  get disableDupCheck(): string {
    return this.configService.get<string>('jwt.disableDupCheck');
  }
}
