import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants/queue';
import { FirebaseConfigModule } from '../../configuration/firebase/configuration.module';
import { MonitoringModule } from '../monitoring';
import { User } from '../database/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { PushService } from './channels/push/push.service';
import { NotificationPreference } from '../database/entities/notification-preference.entity';
import { Notification } from '../database/entities/notification.entity';
import { NotificationListener } from './listeners/notification.listener';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { NotificationQueueService } from './queues/notification-queue.service';
import { NotificationQueueProcessor } from './queues/notification.queue';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, NotificationPreference, User]),
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
    EventEmitterModule.forRoot(),
    FirebaseConfigModule,
    MonitoringModule,
    forwardRef(() => UsersModule),
  ],
  providers: [
    NotificationService,
    NotificationQueueService,
    NotificationQueueProcessor,
    PushService,
    NotificationListener,
  ],
  controllers: [NotificationController],
  exports: [NotificationService, NotificationQueueService],
})
export class NotificationModule {}
