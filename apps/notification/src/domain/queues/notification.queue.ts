import { Processor, WorkerHost } from '@nestjs/bullmq';
import { NOTIFICATION_QUEUE } from '@shared/constants/queue';
import { Job } from 'bullmq';
import { NotificationHandlerFactory } from '../handlers/notification-handler.factory';

@Processor(NOTIFICATION_QUEUE)
export class NotificationQueueProcessor extends WorkerHost {
  constructor(private readonly handlerFactory: NotificationHandlerFactory) {
    super();
  }

  async process(job: Job) {
    const handler = this.handlerFactory.getHandler(job.data.type);
    return handler.handle(job);
  }
}
