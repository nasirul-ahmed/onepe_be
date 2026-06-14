import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { Job } from 'bullmq';
import { NotificationHandlerInterface, SingleNotificationJob } from '../interfaces/notification.interface';
import { NotificationService } from '../notification.service';

@Injectable()
export class SingleNotificationHandler implements NotificationHandlerInterface {
  readonly type = NotificationJobType.SINGLE;

  constructor(
    private readonly notificationService: NotificationService,
    private readonly monitor: MonitoringService,
  ) {}

  async handle(job: Job<SingleNotificationJob>) {
    const { payload } = job.data;

    this.monitor.info(`Processing single notification for user ${payload.userId}`);
    
    await this.notificationService.sendNotificationDirect(payload);

    return { success: true };
  }
}
