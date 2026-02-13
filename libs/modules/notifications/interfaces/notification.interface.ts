import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { Notification } from '../../database/entities/notification.entity';

export interface NotificationPayload {
  userId: string;
  channel: NotificationChannel;
  category: NotificationCategory;
  title: string;
  content: string;
  actionUrl?: string;
  metadata?: any;
  priority?: 'low' | 'normal' | 'high';
  scheduleAt?: Date;
}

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
  type: 'single' | 'bulk' | 'broadcast';
  payload?: NotificationPayload;
  userIds?: string[];
  basePayload?: Omit<NotificationPayload, 'userId'>;
  batchSize?: number;
}
