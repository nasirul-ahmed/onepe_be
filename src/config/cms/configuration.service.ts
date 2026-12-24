import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CmsConfigService {
  constructor(private readonly configService: ConfigService) {}

  get jwtSecret(): string {
    return this.configService.get<string>('cms.jwtSecret');
  }

  get totpKey(): string {
    return this.configService.get<string>('cms.totpKey');
  }

  get accessValidity(): string {
    return this.configService.get<string>('cms.accessValidity');
  }

  get totpIssuer(): string {
    return this.configService.get<string>('cms.totpIssuer');
  }
}
