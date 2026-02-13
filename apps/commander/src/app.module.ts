import { Module } from '@nestjs/common';
import { TestCommand } from './commands/test.command';

@Module({
  providers: [TestCommand],
})
export class AppModule {}
