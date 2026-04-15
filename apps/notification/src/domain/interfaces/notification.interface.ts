import { Notification } from '@modules/database/entities/notification.entity';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Job } from 'bullmq';

export interface NotificationTemplate {
  subject: string;
  text: string;
  html?: string;
  sms?: string;
  push?: {
    title: string;
    body: string;
  };
}

export interface NotificationChannelInterface {
  send?(notification: Notification): Promise<boolean>;
  validatePayload?(payload: NotificationPayload): boolean;
}

export interface NotificationJob {
  type: NotificationJobType;
  payload?: NotificationPayload;
  userIds?: string[];
  basePayload?: Omit<NotificationPayload, 'userId'>;
  batchSize?: number;
}

export interface SingleNotificationJob {
  type: NotificationJobType.SINGLE;
  payload: NotificationPayload;
}

export interface BulkNotificationJob {
  type: NotificationJobType.BULK;
  userIds: string[];
  basePayload: Omit<NotificationPayload, 'userId'>;
  batchSize?: number;
}

export type SupportedJobs = Job<SingleNotificationJob> | Job<BulkNotificationJob>;

export interface NotificationHandlerInterface {
  readonly type: NotificationJobType;

  handle(job: SupportedJobs): Promise<any>;
}

export const isNotificationJob = (job: SupportedJobs): job is SupportedJobs => {
  return job.data.type === NotificationJobType.SINGLE || job.data.type === NotificationJobType.BULK;
};
