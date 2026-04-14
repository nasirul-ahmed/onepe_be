import { MonitoringService } from '@modules/monitoring';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { NOTIFICATION_QUEUE } from '@shared/constants/queue';
import { NotificationJobName, NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { NotificationJob } from '../interfaces/notification.interface';

@Injectable()
export class NotificationQueueService {
  constructor(
    private monitor: MonitoringService,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue<NotificationJob>,
  ) {}

  async queueSingleNotification(payload: NotificationPayload, priority = 0) {
    const job = await this.notificationQueue.add(
      NotificationJobName.SINGLE_NOTIFICATION,
      {
        type: NotificationJobType.SINGLE,
        payload,
      },
      {
        priority,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
      },
    );

    this.monitor.info(`Queued single notification job ${job.id} for user ${payload.userId}`);
    return job;
  }

  async queueBulkNotification(
    userIds: string[],
    basePayload: Omit<NotificationPayload, 'userId'>,
    options: { batchSize?: number; priority?: number } = {},
  ) {
    const { batchSize = 100, priority = 0 } = options;

    const job = await this.notificationQueue.add(
      NotificationJobName.BULK_NOTIFICATION,
      {
        type: NotificationJobType.BULK,
        userIds,
        basePayload,
        batchSize,
      },
      {
        priority,
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 10000,
        },
      },
    );

    this.monitor.info(`Queued bulk notification job ${job.id} for ${userIds.length} users`);
    return job;
  }

  async queueBroadcastNotification(basePayload: Omit<NotificationPayload, 'userId'>, priority = 0) {
    const job = await this.notificationQueue.add(
      NotificationJobName.BROADCAST_NOTIFICATION,
      {
        type: NotificationJobType.BROADCAST,
        basePayload,
      },
      {
        priority,
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 15000,
        },
      },
    );

    this.monitor.info(`Queued broadcast notification job ${job.id}`);
    return job;
  }

  async getQueueStats() {
    const [waiting, active, completed, failed] = await Promise.all([
      this.notificationQueue.getWaiting(),
      this.notificationQueue.getActive(),
      this.notificationQueue.getCompleted(),
      this.notificationQueue.getFailed(),
    ]);

    return {
      waiting: waiting.length,
      active: active.length,
      completed: completed.length,
      failed: failed.length,
      total: waiting.length + active.length + completed.length + failed.length,
    };
  }

  async pauseQueue() {
    await this.notificationQueue.pause();
    this.monitor.info('Notification queue paused');
  }

  async resumeQueue() {
    await this.notificationQueue.resume();
    this.monitor.info('Notification queue resumed');
  }

  async getJob(jobId: string) {
    return this.notificationQueue.getJob(jobId);
  }
}
