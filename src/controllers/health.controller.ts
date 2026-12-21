import { Controller, Get } from '@nestjs/common';
import { SkipSerialization } from '@shared/decorators/skip-serialization.decorator';

@Controller('health')
export class HealthController {
  constructor() {}

  @Get()
  @SkipSerialization()
  check() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}
