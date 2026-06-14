import { MonitoringService } from '@modules/monitoring';
import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

/*
/* When a notification is successfully sent, it publishes an event with the notification details — no
/* different listeners are currently wired up to act on it, so it's passive tracking.
*/
@Injectable()
export class NotificationListener {
  constructor(private monitor: MonitoringService) {}

  @OnEvent('notification.sent')
  handleNotificationSent(payload: { notificationId: string; channel: string; userId: string }) {
    this.monitor.info(`Notification sent: ${payload.notificationId} via ${payload.channel} to user ${payload.userId}`);
  }

  @OnEvent('notification.failed')
  handleNotificationFailed(payload: { notificationId: string; channel: string; userId: string; error: string }) {
    this.monitor.error(
      `Notification failed: ${payload.notificationId} via ${payload.channel} to user ${payload.userId} — ${payload.error}`,
    );
  }
}
