import { Notification } from '@modules/database/entities/notification.entity';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { NotificationChannelInterface } from '../interfaces/notification.interface';

@Injectable()
export class SmsService implements NotificationChannelInterface {
  constructor(private monitor: MonitoringService) {}

  async send(notification: Notification): Promise<boolean> {
    // TODO: Implement SMS sending via your SMS provider (Twilio, Vonage, etc.)
    this.monitor.info(`[SIMULATED] SMS notification sent to user ${notification.userId}: ${notification.title}`);
    return true;
  }
}
