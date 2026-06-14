import { Injectable } from '@nestjs/common';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationHandlerInterface } from '../interfaces/notification.interface';
import { BulkNotificationHandler } from './bulk-notification.handler';
import { SingleNotificationHandler } from './single-notification.handler';

@Injectable()
export class NotificationHandlerFactory {
  private readonly handlers: Map<NotificationJobType, NotificationHandlerInterface> = new Map();

  constructor(
    private readonly singleHandler: SingleNotificationHandler,
    private readonly bulkHandler: BulkNotificationHandler,
  ) {
    this.handlers.set(NotificationJobType.SINGLE, this.singleHandler);
    this.handlers.set(NotificationJobType.BULK, this.bulkHandler);
  }

  getHandler(type: NotificationJobType): NotificationHandlerInterface {
    const handler = this.handlers.get(type);

    if (!handler) {
      throw new Error(`No handler registered for job type: ${type}`);
    }

    return handler;
  }
}
