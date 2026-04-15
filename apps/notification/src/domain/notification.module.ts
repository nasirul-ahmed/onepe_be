import { FirebaseConfigModule } from '@configuration/firebase';
import { NotificationPreference } from '@modules/database/entities/notification-preference.entity';
import { Notification } from '@modules/database/entities/notification.entity';
import { UserDevice } from '@modules/database/entities/user-devices.entity';
import { User } from '@modules/database/entities/user.entity';
import { UsersModule } from '@modules/users/users.module';
import { BullModule } from '@nestjs/bullmq';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants/queue';
import { EmailService } from './channels/email.service';
import { PushService } from './channels/push.service';
import { SmsService } from './channels/sms.service';
import { BulkNotificationHandler } from './handlers/bulk-notification.handler';
import { NotificationHandlerFactory } from './handlers/notification-handler.factory';
import { SingleNotificationHandler } from './handlers/single-notification.handler';
import { NotificationListener } from './listeners/notification.listener';
import { NotificationService } from './notification.service';
import { NotificationQueueProcessor } from './queues/notification.queue';
import { NotificationQueueService } from './queues/notification-queue.service';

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
    EmailService,
    SmsService,
    NotificationService,
    NotificationListener,
    NotificationQueueService,
    NotificationQueueProcessor,
    SingleNotificationHandler,
    BulkNotificationHandler,
    NotificationHandlerFactory,
  ],
  exports: [NotificationService, NotificationQueueService],
})
export class NotificationModule {}
