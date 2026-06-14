import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { NotificationPreference } from '@shared/interfaces/NotificationPreference';

export function getDefaultChannelPreferences(): Record<string, boolean> {
  return Object.values(NotificationChannel).reduce(
    (acc, channel) => {
      // All channels default ON
      acc[channel] = true;
      return acc;
    },
    {} as Record<string, boolean>,
  );
}

export function getDefaultCategoryPreferences(): Record<string, boolean> {
  return Object.values(NotificationCategory).reduce(
    (acc, category) => {
      acc[category] = category !== NotificationCategory.PROMOTIONAL;
      return acc;
    },
    {} as Record<string, boolean>,
  );
}

export function getDefaultNotificationPreferences(): NotificationPreference {
  return {
    channels: getDefaultChannelPreferences(),
    categories: getDefaultCategoryPreferences(),
  };
}
