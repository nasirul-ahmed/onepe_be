import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { MonitoringService } from 'src/modules/monitoring';
import { NotificationService } from '../notification.service';

@Injectable()
export class NotificationListener {
  constructor(
    private monitor: MonitoringService,
    private readonly notificationService: NotificationService,
  ) {}

  @OnEvent('transaction.created')
  async handleTransactionCreatedEvent(payload: any) {
    const { userId, amount, type, reference } = payload;

    await this.notificationService.sendNotification({
      userId,
      channel: NotificationChannel.IN_APP,
      category: NotificationCategory.TRANSACTION,
      title: `Transaction ${type}`,
      content: `Your ${type} transaction of $${amount} was processed. Reference: ${reference}`,
      metadata: payload,
    });

    // Also send email notification
    await this.notificationService.sendNotification({
      userId,
      channel: NotificationChannel.EMAIL,
      category: NotificationCategory.TRANSACTION,
      title: `Transaction ${type} Notification`,
      content: `Your ${type} transaction of $${amount} was processed. Reference: ${reference}`,
      metadata: payload,
    });
  }

  @OnEvent('user.registered')
  async handleUserRegisteredEvent(payload: any) {
    const { userId, email } = payload;

    await this.notificationService.sendNotification({
      userId,
      channel: NotificationChannel.EMAIL,
      category: NotificationCategory.SYSTEM,
      title: 'Welcome to OnePe!',
      content: 'Thank you for registering with OnePe. Your account has been successfully created.',
      metadata: { email },
    });
  }

  @OnEvent('recharge.completed')
  async handleRechargeCompletedEvent(payload: any) {
    const { userId, amount, provider } = payload;

    await this.notificationService.sendNotification({
      userId,
      channel: NotificationChannel.IN_APP,
      category: NotificationCategory.RECHARGE,
      title: 'Recharge Successful',
      content: `Your wallet has been recharged with $${amount} via ${provider}.`,
      metadata: payload,
    });
  }

  @OnEvent('security.alert')
  async handleSecurityAlertEvent(payload: any) {
    const { userId, message, severity } = payload;

    await this.notificationService.sendNotification({
      userId,
      channel: NotificationChannel.EMAIL,
      category: NotificationCategory.SECURITY,
      title: `Security Alert: ${severity}`,
      content: message,
      metadata: payload,
    });

    // Also send SMS for critical alerts
    if (severity === 'critical') {
      await this.notificationService.sendNotification({
        userId,
        channel: NotificationChannel.SMS,
        category: NotificationCategory.SECURITY,
        title: 'Security Alert',
        content: message,
        metadata: payload,
      });
    }
  }
}
