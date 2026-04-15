import { MonitoringService } from '@monitoring';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { NOTIFICATION_QUEUE } from '@shared/constants/queue';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { BulkNotificationJob, SingleNotificationJob } from '../interfaces/notification.interface';

export type NotificationJob = SingleNotificationJob | BulkNotificationJob;

@Injectable()
export class NotificationQueueService {
  constructor(
    private monitor: MonitoringService,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
  ) {}

  async queueSingleNotification(payload: NotificationPayload) {
    const job = await this.notificationQueue.add(
      'single-notification',
      {
        type: NotificationJobType.SINGLE,
        payload,
      } as SingleNotificationJob,
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      },
    );

    this.monitor.info(`Queued single notification job ${job.id} for user ${payload.userId}`);
    return job;
  }

  async queueBulkNotification(
    userIds: string[],
    payload: Omit<NotificationPayload, 'userId'>,
    batchSize = 100,
  ) {
    const job = await this.notificationQueue.add(
      'bulk-notification',
      {
        type: NotificationJobType.BULK,
        userIds,
        basePayload: payload,
        batchSize,
      } as BulkNotificationJob,
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      },
    );

    this.monitor.info(`Queued bulk notification job ${job.id} for ${userIds.length} users`);
    return job;
  }

  async getQueueStats() {
    const [waiting, active, completed, failed] = await Promise.all([
      this.notificationQueue.getWaitingCount(),
      this.notificationQueue.getActiveCount(),
      this.notificationQueue.getCompletedCount(),
      this.notificationQueue.getFailedCount(),
    ]);

    return { waiting, active, completed, failed };
  }

  async pauseQueue() {
    await this.notificationQueue.pause();
  }

  async resumeQueue() {
    await this.notificationQueue.resume();
  }
}
