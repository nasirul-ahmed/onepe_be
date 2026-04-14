import { AuthModule } from '@modules/auth';
import { UsersModule } from '@modules/users/users.module';
import { Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller';
import { BullModule } from '@nestjs/bullmq';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants';
import { UserController } from './controllers/user.controller';

@Module({
  imports: [AuthModule, UsersModule, BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG)],
  controllers: [AuthController, UserController],
  providers: [],
})
export class ApiModule {}
