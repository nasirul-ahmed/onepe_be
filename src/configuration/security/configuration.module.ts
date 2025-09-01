import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './configuration';
import { SecurityConfigService } from './configuration.service';

@Module({
  imports: [ConfigModule.forFeature(configuration)],
  providers: [SecurityConfigService],
  exports: [SecurityConfigService],
})
export class SecurityConfigModule {}
