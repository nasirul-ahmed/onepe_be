import { Notification } from '@modules/database/entities/notification.entity';
import { Injectable } from '@nestjs/common';
import { NotificationChannelInterface } from '../interfaces/notification.interface';

@Injectable()
export class InAppService implements NotificationChannelInterface {
  constructor() {}
  // private socketGateway: SockeTGateway

  async send(notification: Notification): Promise<boolean> {
    // Emit via Socket.io
    // this.socketGateway.notifyUser(notification.userId, notification);
    return true;
  }
}
