import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotificationStatus } from '@shared/enums/notification.enum';
import { ClientError } from '@shared/errors/client/client.error';
import * as admin from 'firebase-admin';
import { Message } from 'firebase-admin/lib/messaging/messaging-api';
import { FirebaseConfigService } from 'src/configuration/firebase';
import { MonitoringService } from 'src/modules/monitoring';
import { UsersService } from 'src/modules/users/users.service';
import { Notification } from '../../../database/entities/notification.entity';
import { NotificationChannelInterface, NotificationPayload } from '../../interfaces/notification.interface';

export type TopicMessageResponse = admin.messaging.MessagingTopicManagementResponse;

@Injectable()
export class PushService implements NotificationChannelInterface {
  private firebaseApp: admin.app.App;

  constructor(
    private monitor: MonitoringService,
    private readonly firebaseConfigService: FirebaseConfigService,
    private readonly usersService: UsersService,
  ) {
    this.initializeFirebase();
  }

  private initializeFirebase() {
    try {
      // Check if Firebase is enabled
      if (!this.firebaseConfigService.enabled) {
        this.monitor.warn('Firebase is disabled. Push notifications will be simulated.');
        return;
      }

      // Validate configuration
      const validation = this.firebaseConfigService.validateConfiguration();
      if (!validation.isValid) {
        this.monitor.warn('Firebase configuration invalid:', { data: { errors: validation.errors } });
        this.monitor.warn('Push notifications will be simulated.');
        return;
      }

      // Get app options
      const appOptions = this.firebaseConfigService.getAppOptions();
      if (!appOptions) {
        this.monitor.warn('Could not get Firebase app options. Push notifications will be simulated.');
        return;
      }

      // Initialize Firebase app
      this.firebaseApp = admin.initializeApp(appOptions);
      this.monitor.debug('Firebase Admin SDK initialized successfully');
    } catch (error) {
      this.monitor.error('Failed to initialize Firebase Admin SDK', { error });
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
      throw new ClientError({
        context: 'PushService.sendToMultiple',
        code: ErrorCodes.FIREBASE_NOT_INITIALIZED,
      });
    }

    try {
      const message: admin.messaging.MulticastMessage = {
        tokens,
        notification: {
          title: payload.title,
          body: payload.content,
        },
        data: payload.data || {},
      };

      return await this.firebaseApp.messaging().sendEachForMulticast(message);
    } catch (error) {
      this.monitor.error('Failed to send multicast push notification', { error });
      throw new ClientError({
        context: 'PushService.sendToMultiple',
        code: ErrorCodes.FIREBASE_SEND_ERROR,
      });
    }
  }

  async subscribeToTopic(tokens: string[], topic: string): Promise<TopicMessageResponse> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot subscribe to topic');
      throw new ClientError({
        context: 'PushService.subscribeToTopic',
        code: ErrorCodes.FIREBASE_NOT_INITIALIZED,
      });
    }

    try {
      return await this.firebaseApp.messaging().subscribeToTopic(tokens, topic);
    } catch (error) {
      this.monitor.error('Failed to subscribe to topic', { error, data: { topic, tokenCount: tokens.length } });
      throw new ClientError({
        context: 'PushService.subscribeToTopic',
        code: ErrorCodes.FIREBASE_SEND_ERROR,
      });
    }
  }

  async unsubscribeFromTopic(tokens: string[], topic: string): Promise<TopicMessageResponse> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot unsubscribe from topic');
      throw new ClientError({
        context: 'PushService.unsubscribeFromTopic',
        code: ErrorCodes.FIREBASE_NOT_INITIALIZED,
      });
    }

    try {
      return await this.firebaseApp.messaging().unsubscribeFromTopic(tokens, topic);
    } catch (error) {
      this.monitor.error('Failed to unsubscribe from topic', { error, data: { topic, tokenCount: tokens.length } });
      throw new ClientError({
        context: 'PushService.unsubscribeFromTopic',
        code: ErrorCodes.FIREBASE_SEND_ERROR,
      });
    }
  }

  async sendToTopic(topic: string, payload: any): Promise<string> {
    if (!this.firebaseApp) {
      this.monitor.warn('Firebase not initialized, cannot send to topic');
      throw new ClientError({
        context: 'PushService.sendToTopic',
        code: ErrorCodes.FIREBASE_NOT_INITIALIZED,
      });
    }

    try {
      const message: admin.messaging.Message = {
        topic,
        notification: {
          title: payload.title,
          body: payload.content,
        },
        data: payload.data || {},
      };

      return await this.firebaseApp.messaging().send(message);
    } catch (error) {
      this.monitor.error('Failed to send to topic', { error, data: { topic } });
      throw new ClientError({
        context: 'PushService.sendToTopic',
        code: ErrorCodes.FIREBASE_SEND_ERROR,
      });
    }
  }
}
