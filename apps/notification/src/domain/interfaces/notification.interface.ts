import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { Notification } from '@modules/database/entities/notification.entity';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';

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
