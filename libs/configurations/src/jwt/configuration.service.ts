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

  get validity(): string {
    return this.configService.get<string>('jwt.validity');
  }

  get adminSecret(): string {
    return this.configService.get<string>('jwt.adminSecret');
  }

  get disableDupCheck(): string {
    return this.configService.get<string>('jwt.disableDupCheck');
  }
}
