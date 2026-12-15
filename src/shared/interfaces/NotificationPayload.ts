import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';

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
