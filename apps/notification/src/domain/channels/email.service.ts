import { Notification } from '@modules/database/entities/notification.entity';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { NotificationChannelInterface } from '../interfaces/notification.interface';

@Injectable()
export class EmailService implements NotificationChannelInterface {
  constructor(private monitor: MonitoringService) {}

  async send(notification: Notification): Promise<boolean> {
    // TODO: Implement email sending via your email provider (SendGrid, SES, etc.)
    this.monitor.info(`[SIMULATED] Email notification sent to user ${notification.userId}: ${notification.title}`);
    return true;
  }
}
