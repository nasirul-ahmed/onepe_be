import { NotificationJobName, NotificationJobType, NotificationPriority } from '@shared/enums/notification-queue.enum';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';

export class NotificationQueueHelper {
  static async queueSingleNotification(
    queue: Queue,
    payload: NotificationPayload,
    priority: number = NotificationPriority.NORMAL,
  ) {
    return queue.add(
      NotificationJobName.SINGLE_NOTIFICATION,
      {
        type: NotificationJobType.SINGLE,
        payload,
      },
      {
        priority,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      },
    );
  }

  static async queueBulkNotification(
    queue: Queue,
    userIds: string[],
    basePayload: Omit<NotificationPayload, 'userId'>,
    priority: number = NotificationPriority.NORMAL,
  ) {
    return queue.add(
      NotificationJobName.BULK_NOTIFICATION,
      {
        type: NotificationJobType.BULK,
        userIds,
        basePayload,
      },
      {
        priority,
        attempts: 2,
        backoff: { type: 'exponential', delay: 10000 },
      },
    );
  }

  static async queueBroadcastNotification(
    queue: Queue,
    basePayload: Omit<NotificationPayload, 'userId'>,
    priority: number = NotificationPriority.NORMAL,
  ) {
    return queue.add(
      NotificationJobName.BROADCAST_NOTIFICATION,
      {
        type: NotificationJobType.BROADCAST,
        basePayload,
      },
      {
        priority,
        attempts: 2,
        backoff: { type: 'exponential', delay: 15000 },
      },
    );
  }
}
