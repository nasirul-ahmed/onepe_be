import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntegrationsConfigOptions } from './configuration';

@Injectable()
export class IntegrationsConfigService {
  constructor(private readonly configService: ConfigService) {}

  get plansApi(): IntegrationsConfigOptions['plansApi'] {
    return this.configService.get('integrations.plansApi');
  }

  get operatorLookup(): IntegrationsConfigOptions['operatorLookup'] {
    return this.configService.get('integrations.operatorLookup');
  }

  get twilio(): IntegrationsConfigOptions['twilio'] {
    return this.configService.get('integrations.twilio');
  }
}
