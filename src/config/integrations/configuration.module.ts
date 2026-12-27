import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration from './configuration';
import { IntegrationsConfigService } from './configuration.service';

@Module({
  imports: [ConfigModule.forRoot({ load: [configuration], envFilePath: ['.env'] })],
  providers: [ConfigService, IntegrationsConfigService],
  exports: [ConfigService, IntegrationsConfigService],
})
export class IntegrationsConfigModule {}
