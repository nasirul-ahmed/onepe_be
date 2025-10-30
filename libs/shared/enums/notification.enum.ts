export enum NotificationChannel {
  EMAIL = 'email',
  SMS = 'sms',
  PUSH = 'push',
  IN_APP = 'in_app',
}

export enum NotificationStatus {
  PENDING = 'pending',
  SENT = 'sent',
  DELIVERED = 'delivered',
  FAILED = 'failed',
  READ = 'read',
}

export enum NotificationCategory {
  TRANSACTION = 'transaction',
  SECURITY = 'security',
  PROMOTIONAL = 'promotional',
  SYSTEM = 'system',
  WALLET = 'wallet',
  RECHARGE = 'recharge',
}
