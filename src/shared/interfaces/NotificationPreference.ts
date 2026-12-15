import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';

export interface NotificationPreference {
  channels: Partial<Record<NotificationChannel, boolean>> & Record<string, boolean>;
  categories: Partial<Record<NotificationCategory, boolean>> & Record<string, boolean>;
}
