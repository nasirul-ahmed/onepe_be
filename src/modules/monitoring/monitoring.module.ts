import { Global, Module } from '@nestjs/common';
import { MonitoringService } from './monitoring.service';
import { AppLoggerModule } from '../app-logger';

@Global()
@Module({
  imports: [AppLoggerModule],
  providers: [MonitoringService],
  exports: [MonitoringService],
})
export class MonitoringModule {}
