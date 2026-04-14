export enum NotificationJobType {
  SINGLE = 'single',
  BULK = 'bulk',
  BROADCAST = 'broadcast',
}

export enum NotificationJobName {
  SINGLE_NOTIFICATION = 'single-notification',
  BULK_NOTIFICATION = 'bulk-notification',
  BROADCAST_NOTIFICATION = 'broadcast-notification',
}

export enum NotificationPriority {
  LOW = 0,
  NORMAL = 1,
  HIGH = 10,
  URGENT = 20,
}
