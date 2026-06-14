import { FirebaseConfigModule } from '@configuration/firebase';
import { Notification } from '@modules/database/entities/notification.entity';
import { UserDevice } from '@modules/database/entities/user-devices.entity';
import { User } from '@modules/database/entities/user.entity';
import { UsersModule } from '@modules/users/users.module';
import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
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
import { NotificationQueueService } from './queues/notification-queue.service';
import { NotificationQueueProcessor } from './queues/notification.queue';
import { UserPreference } from '@modules/database/entities/user-preferences.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, User, UserPreference, UserDevice]),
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
