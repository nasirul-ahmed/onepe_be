import { FirebaseConfigModule } from '@configuration/firebase';
import { NotificationPreference } from '@modules/database/entities/notification-preference.entity';
import { Notification } from '@modules/database/entities/notification.entity';
import { UserDevice } from '@modules/database/entities/user-devices.entity';
import { User } from '@modules/database/entities/user.entity';
import { UsersModule } from '@modules/users/users.module';
import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants/queue';
import { PushService } from './channels/push/push.service';
import { NotificationListener } from './listeners/notification.listener';
import { NotificationService } from './notification.service';
import { NotificationQueueService } from './queues/notification-queue.service';
import { NotificationQueueProcessor } from './queues/notification.queue';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, NotificationPreference, User, UserDevice]),
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
    EventEmitterModule.forRoot(),
    FirebaseConfigModule,
    forwardRef(() => UsersModule),
  ],
  providers: [
    PushService,
    NotificationService,
    NotificationListener,
    NotificationQueueService,
    NotificationQueueProcessor,
  ],
  exports: [NotificationService, NotificationQueueService],
})
export class NotificationModule {}
