import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationStatus } from '@shared/enums/notification.enum';
import * as admin from 'firebase-admin';
import { Message } from 'firebase-admin/lib/messaging/messaging-api';
import { MonitoringService } from 'src/modules/monitoring';
import { UsersService } from 'src/modules/users/users.service';
import { Notification } from '../../entities/notification.entity';
import { NotificationChannelInterface, NotificationPayload } from '../../interfaces/notification.interface';

export type TopicMessageResponse = admin.messaging.MessagingTopicManagementResponse;

@Injectable()
export class PushService implements NotificationChannelInterface {
  private firebaseApp: admin.app.App;

  constructor(
    private monitor: MonitoringService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    this.initializeFirebase();
  }

  private initializeFirebase() {
    try {
      const serviceAccount = JSON.parse(this.configService.get<string>('FIREBASE_SERVICE_ACCOUNT') || '{}');

      if (Object.keys(serviceAccount).length === 0) {
        this.monitor.warn('FIREBASE_SERVICE_ACCOUNT not configured. Push notifications will be simulated.');
        return;
      }

      this.firebaseApp = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });

      this.monitor.debug('Firebase Admin SDK initialized successfully');
    } catch (error) {
      this.monitor.error('Failed to initialize Firebase Admin SDK', error);
    }
  }

  validatePayload(payload: NotificationPayload): boolean {
    return !!(payload.title && payload.content);
  }

  async send(notification: Notification): Promise<boolean> {
    try {
      // Get user's push token
      const user = await this.usersService.findById(notification.userId);

      if (!user || !user.pushToken) {
        this.monitor.warn(`User ${notification.userId} has no push token registered`);
        return false;
      }

      const message: Message = {
        token: user.pushToken,
        notification: {
          title: notification.title,
          body: notification.content,
        },
        data: {
          actionUrl: notification.actionUrl || '',
          category: notification.category,
          notificationId: notification.id,
          ...notification.metadata,
        },
        android: {
          priority: 'high',
        },
        apns: {
          payload: {
            aps: {
              sound: 'default',
              badge: 1,
            },
          },
        },
      };

      // Send push notification
      if (this.firebaseApp) {
        const response = await this.firebaseApp.messaging().send(message);
        this.monitor.info(`Push notification sent successfully: `, { data: response });

        // Update notification status
        notification.status = NotificationStatus.SENT;
        notification.externalId = response;
      } else {
        // Simulate push notification in development
        this.monitor.info(
          `SIMULATED Push notification to ${user.pushToken}: ${notification.title} - ${notification.content}`,
        );
        notification.status = NotificationStatus.SENT;
        notification.externalId = 'simulated-' + Date.now();
      }

      return true;
    } catch (error) {
      this.monitor.error(`Failed to send push notification: ${error.message}`, error.stack);
      notification.status = NotificationStatus.FAILED;
      notification.errorMessage = error.message;
      return false;
    }
  }

  async sendToMultiple(tokens: string[], payload: any): Promise<admin.messaging.BatchResponse> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot send to multiple devices');
      throw new Error('Firebase not initialized');
    }

    const message: admin.messaging.MulticastMessage = {
      tokens,
      notification: {
        title: payload.title,
        body: payload.content,
      },
      data: payload.data || {},
    };

    return this.firebaseApp.messaging().sendEachForMulticast(message);
  }

  async subscribeToTopic(tokens: string[], topic: string): Promise<TopicMessageResponse> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot subscribe to topic');
      throw new Error('Firebase not initialized');
    }

    return this.firebaseApp.messaging().subscribeToTopic(tokens, topic);
  }

  async unsubscribeFromTopic(tokens: string[], topic: string): Promise<TopicMessageResponse> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot unsubscribe from topic');
      throw new Error('Firebase not initialized');
    }

    return this.firebaseApp.messaging().unsubscribeFromTopic(tokens, topic);
  }

  async sendToTopic(topic: string, payload: any): Promise<string> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot send to topic');
      throw new Error('Firebase not initialized');
    }

    const message: admin.messaging.Message = {
      topic,
      notification: {
        title: payload.title,
        body: payload.content,
      },
      data: payload.data || {},
    };

    return this.firebaseApp.messaging().send(message);
  }
}
