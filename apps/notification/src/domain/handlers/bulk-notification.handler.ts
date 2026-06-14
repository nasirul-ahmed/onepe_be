import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { Job } from 'bullmq';
import { BulkNotificationJob, NotificationHandlerInterface } from '../interfaces/notification.interface';
import { NotificationService } from '../notification.service';

@Injectable()
export class BulkNotificationHandler implements NotificationHandlerInterface {
  readonly type = NotificationJobType.BULK;

  constructor(
    private readonly notificationService: NotificationService,
    private readonly monitor: MonitoringService,
  ) {}

  async handle(job: Job<BulkNotificationJob>) {
    const { userIds, basePayload, batchSize = 100 } = job.data;

    this.monitor.info(`Processing bulk notification for ${userIds.length} users`);

    let processed = 0;
    let failed = 0;

    for (let i = 0; i < userIds.length; i += batchSize) {
      const batch = userIds.slice(i, i + batchSize);

      const results = await Promise.allSettled(
        batch.map((userId) => this.notificationService.sendNotificationDirect({ ...basePayload, userId })),
      );

      results.forEach((result, idx) => {
        if (result.status === 'fulfilled') {
          processed++;
        } else {
          failed++;
          this.monitor.error(`Failed to send to user ${batch[idx]}: ${result.reason?.message}`);
        }
      });

      await job.updateProgress(Math.round(((i + batch.length) / userIds.length) * 100));
    }

    this.monitor.info(`Bulk notification completed: ${processed} sent, ${failed} failed`);
    return { processed, failed };
  }
}
