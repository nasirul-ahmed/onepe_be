import { User } from '@modules/database/entities/user.entity';
import { MonitoringService } from '@monitoring';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NOTIFICATION_QUEUE } from '@shared/constants/queue';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { UserStatus } from '@shared/enums/user-enums';
import { ClientError } from '@shared/errors/client/client.error';
import { timer } from '@shared/helpers/utils';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { NotificationJob } from '../interfaces/notification.interface';
import { NotificationService } from '../notification.service';

@Processor(NOTIFICATION_QUEUE)
export class NotificationQueueProcessor extends WorkerHost {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly monitor: MonitoringService,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
  ) {
    super();
    console.log('NotificationQueueProcessor initialized');
  }

  async process(job: Job<NotificationJob>) {
    this.monitor.info(`Processing ${job.data.type} notification job ${job.id}`);

    try {
      switch (job.data.type) {
        case NotificationJobType.SINGLE:
          return await this.processSingle(job);
        case NotificationJobType.BULK:
          return await this.processBulk(job);
        case NotificationJobType.BROADCAST:
          return await this.processBroadcast(job);
        default:
          throw new ClientError({
            context: 'NotificationQueueProcessor',
            code: ErrorCodes.NOTIFICATION_JOB_INVALID,
            public: { jobType: job.data.type },
          });
      }
    } catch (error) {
      this.monitor.error(`Failed to process job ${job.id}: ${error.message}`, { error: error.stack });
      throw error;
    }
  }

  private async processSingle(job: Job<NotificationJob>) {
    const { payload } = job.data;
    if (!payload) {
      throw new ClientError({
        context: 'NotificationQueueProcessor',
        code: ErrorCodes.NOTIFICATION_PAYLOAD_INVALID,
      });
    }

    await this.notificationService.sendNotificationDirect(payload);
    this.monitor.info(`Successfully processed single notification for user ${payload.userId}`);
  }

  private async processBulk(job: Job<NotificationJob>) {
    const { userIds, basePayload, batchSize = 100 } = job.data;
    if (!userIds || !basePayload) {
      throw new ClientError({
        context: 'NotificationQueueProcessor',
        code: ErrorCodes.NOTIFICATION_PAYLOAD_INVALID,
      });
    }

    let processed = 0;
    let failed = 0;

    for (let i = 0; i < userIds.length; i += batchSize) {
      const batch = userIds.slice(i, i + batchSize);

      const promises = batch.map(async (userId) => {
        try {
          await this.notificationService.sendNotificationDirect({
            ...basePayload,
            userId,
          });
          processed++;
        } catch (error) {
          failed++;
          this.monitor.error(`Failed to send notification to user ${userId}: ${error.message}`, { error });
        }
      });

      await Promise.allSettled(promises);

      // Update progress
      const progress = Math.round(((i + batch.length) / userIds.length) * 100);
      await job.updateProgress(progress);

      // Small delay between batches
      if (i + batchSize < userIds.length) {
        await timer(100);
      }
    }

    this.monitor.info(`Bulk notification completed: ${processed} sent, ${failed} failed`);
    return { totalUsers: userIds.length, processed, failed };
  }

  private async processBroadcast(job: Job<NotificationJob>) {
    const { basePayload } = job.data;
    if (!basePayload) {
      throw new ClientError({
        context: 'NotificationQueueProcessor',
        code: ErrorCodes.NOTIFICATION_PAYLOAD_INVALID,
      });
    }

    // Simple pagination approach - fetch users in chunks directly from DB
    const batchSize = 1000;
    // const offset = 0;
    let totalProcessed = 0;

    this.monitor.info('Starting broadcast with direct DB pagination');

    // while (true) {
    //   // Fetch a batch of active user IDs from database
    //   const userBatch = await this.getUserBatch(offset, batchSize);

    //   if (userBatch.length === 0) {
    //     break; // No more users to process
    //   }

    //   // Create a bulk job for this batch
    //   const bulkJobData: NotificationJob = {
    //     type: 'bulk',
    //     userIds: userBatch,
    //     basePayload,
    //     batchSize: 100,
    //   };

    //   // Process this batch as bulk notification
    //   await this.processBulk({ ...job, data: bulkJobData } as Job<NotificationJob>);

    //   totalProcessed += userBatch.length;
    //   offset += batchSize;

    //   this.monitor.info(`Processed batch: ${userBatch.length} users, total: ${totalProcessed}`);

    //   // Small delay to prevent DB overload
    //   await timer(100);
    // }

    // Refactored to avoid blocking event loop for large user bases
    await new Promise<void>((resolve) => {
      const step = async (offset: number) => {
        const userBatch = await this.getUserBatch(offset, batchSize);

        if (userBatch.length === 0) {
          resolve();
          return; // No more users to process
        }

        const bulkJobData: NotificationJob = {
          type: NotificationJobType.BULK,
          userIds: userBatch,
          basePayload,
          batchSize: 50,
        };

        await this.processBulk({ ...job, data: bulkJobData } as Job<NotificationJob>);

        totalProcessed += userBatch.length;
        this.monitor.info(`Processed batch: ${userBatch.length} users, total: ${totalProcessed}`);

        // Schedule next step with setTimeout(0) to yield back to event loop
        setTimeout(() => step(offset + batchSize), 0);
      };

      // Yes, I know step returns a Promise, and I’m intentionally ignoring it.
      void step(0);
    });

    this.monitor.info(`Broadcast completed: ${totalProcessed} users processed`);
    return { totalUsers: totalProcessed, method: 'direct_db_pagination' };
  }

  private async getUserBatch(offset: number, limit: number): Promise<string[]> {
    this.monitor.debug(`Fetching user batch: offset=${offset}, limit=${limit}`);

    const users = await this.userRepository.find({
      select: ['id'],
      where: {
        status: UserStatus.ACTIVE,
      },
      skip: offset,
      take: limit,
      order: { id: 'ASC' },
    });

    return users.map((user) => user.id);
  }
}
