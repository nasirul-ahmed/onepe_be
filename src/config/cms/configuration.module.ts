import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration from './configuration';
import { CmsConfigService } from './configuration.service';

@Module({
  imports: [ConfigModule.forRoot({ load: [configuration], envFilePath: ['.env'] })],
  providers: [ConfigService, CmsConfigService],
  exports: [ConfigService, CmsConfigService],
})
export class CmsConfigModule {}
