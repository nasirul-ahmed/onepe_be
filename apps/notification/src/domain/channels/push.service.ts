import { FirebaseConfigService } from '@configuration/firebase';
import { Notification } from '@modules/database/entities/notification.entity';
import { UserDevice } from '@modules/database/entities/user-devices.entity';
import { MonitoringService } from '@modules/monitoring';
import { UsersService } from '@modules/users/users.service';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotificationStatus } from '@shared/enums/notification.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import * as admin from 'firebase-admin';
import { messaging } from 'firebase-admin';
import { Repository } from 'typeorm';
import { NotificationChannelInterface } from '../interfaces/notification.interface';

export type TopicMessageResponse = admin.messaging.MessagingTopicManagementResponse;

@Injectable()
export class PushService implements NotificationChannelInterface {
  private firebaseApp: admin.app.App;

  constructor(
    private monitor: MonitoringService,
    private readonly firebaseConfigService: FirebaseConfigService,
    private readonly usersService: UsersService,
    @InjectRepository(UserDevice) private readonly deviceRepository: Repository<UserDevice>,
  ) {
    this.initializeFirebase();
  }

  private initializeFirebase() {
    try {
      this.monitor.debug(
        'Initializing Firebase, status: ' + (this.firebaseConfigService.enabled ? 'enabled' : 'disabled'),
      );
      if (!this.firebaseConfigService.enabled) {
        this.monitor.warn('Firebase is disabled. Push notifications will be simulated.');
        return;
      }

      const validation = this.firebaseConfigService.validateConfiguration();
      if (!validation.isValid) {
        this.monitor.warn('Firebase configuration invalid:', { data: { errors: validation.errors } });
        return;
      }

      const appOptions = this.firebaseConfigService.getAppOptions();
      if (!appOptions) {
        this.monitor.warn('Could not get Firebase app options. Push notifications will be simulated.');
        return;
      }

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
      // Get user's active devices
      const devices = await this.deviceRepository.find({
        where: {
          userId: notification.userId,
          isActive: true,
        },
      });

      if (!devices || devices.length === 0) {
        this.monitor.warn(`User ${notification.userId} has no active devices registered`);
        return false;
      }

      // Track successful and failed sends
      let successCount = 0;
      const failedTokens: string[] = [];

      // Send to each eligible device
      for (const device of devices) {
        try {
          const message = this.buildMessage(device.deviceToken, notification);

          if (this.firebaseApp) {
            const response = await this.firebaseApp.messaging().send(message);
            this.monitor.debug(`Push notification sent to device ${device.id}: ${response}`);

            // Update device last active timestamp
            device.lastActiveAt = new Date();
            await this.deviceRepository.save(device);

            successCount++;
          } else {
            // Simulation mode
            this.monitor.info(`SIMULATED Push notification to ${device.deviceToken}: ${notification.title}`);
            successCount++;
          }
        } catch (error: any) {
          this.monitor.error(`Failed to send to device ${device.id}: ${error.message}`);

          // Check if token is invalid and should be deactivated
          if (this.isTokenInvalidError(error)) {
            await this.invalidateDeviceToken(device);
          }

          failedTokens.push(device.deviceToken);
        }
      }

      // Update notification status
      if (successCount > 0) {
        notification.status =
          successCount === devices.length ? NotificationStatus.SENT : NotificationStatus.PARTIALLY_SENT;
        notification.metadata = {
          ...notification.metadata,
          successCount,
          failedCount: failedTokens.length,
          failedTokens: failedTokens.length > 0 ? failedTokens : undefined,
        };
      } else {
        notification.status = NotificationStatus.FAILED;
      }

      return successCount > 0;
    } catch (error: any) {
      this.monitor.error(`Failed to send push notification: ${error.message}`, error.stack);
      notification.status = NotificationStatus.FAILED;
      notification.errorMessage = error.message;
      return false;
    }
  }

  private buildMessage(token: string, notification: Notification): messaging.Message {
    return {
      token,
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
        notification: {
          sound: 'default',
          clickAction: notification.actionUrl ? 'OPEN_URL' : undefined,
        },
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
            badge: 1,
            'content-available': 1,
          },
        },
        headers: {
          'apns-priority': '10',
        },
      },
    };
  }

  private isTokenInvalidError(error: any): boolean {
    // FCM error codes that indicate token is invalid
    const invalidTokenErrors = [
      'messaging/invalid-registration-token',
      'messaging/registration-token-not-registered',
      'messaging/invalid-argument',
    ];

    return (
      invalidTokenErrors.includes(error.code) ||
      error.message?.includes('NotRegistered') ||
      error.message?.includes('InvalidRegistration')
    );
  }

  private async invalidateDeviceToken(device: UserDevice): Promise<void> {
    device.isActive = false;
    device.invalidatedAt = new Date();
    await this.deviceRepository.save(device);

    this.monitor.warn(`Device token invalidated for device ${device.id}`, {
      data: {
        userId: device.userId,
        deviceToken: device.deviceToken,
      },
    });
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
        data: {
          ...payload.data,
          timestamp: Date.now().toString(),
        },
        android: {
          priority: 'high',
        },
        apns: {
          payload: {
            aps: {
              sound: 'default',
            },
          },
        },
      };

      const response = await this.firebaseApp.messaging().sendEachForMulticast(message);

      // Handle failed tokens
      if (response.failureCount > 0) {
        response.responses.forEach((resp, idx) => {
          if (!resp.success && resp.error) {
            const token = tokens[idx];
            this.monitor.warn(`Failed to send to token: ${token}`, {
              data: {
                error: resp.error,
              },
            });

            // Check if token should be invalidated
            if (this.isTokenInvalidError(resp.error)) {
              this.invalidateDeviceTokenByToken(token).catch((e) =>
                this.monitor.error('Failed to invalidate device token', { error: e }),
              );
            }
          }
        });
      }

      return response;
    } catch (error) {
      this.monitor.error('Failed to send multicast push notification', { error });
      throw new ClientError({
        context: 'PushService.sendToMultiple',
        code: ErrorCodes.FIREBASE_SEND_ERROR,
      });
    }
  }

  private async invalidateDeviceTokenByToken(token: string): Promise<void> {
    await this.deviceRepository.update(
      { deviceToken: token, isActive: true },
      {
        isActive: false,
        invalidatedAt: new Date(),
      },
    );
  }

  async registerDevice(
    userId: string,
    deviceData: {
      deviceToken: string;
      deviceName?: string;
      deviceModel?: string;
      platform?: string;
      osVersion?: string;
      appVersion?: string;
    },
  ): Promise<UserDevice> {
    // Check if device already exists
    let device = await this.deviceRepository.findOne({
      where: { deviceToken: deviceData.deviceToken },
    });

    if (device) {
      device.isActive = true;
      device.lastActiveAt = new Date();
      device.extraData = { ...device.extraData, ...deviceData };

      if (device.userId !== userId) {
        device.userId = userId;
      }
    } else {
      // Create new device
      device = this.deviceRepository.create({
        userId,
        ...deviceData,
        isActive: true,
        lastActiveAt: new Date(),
      });
    }

    return this.deviceRepository.save(device);
  }

  async unregisterDevice(token: string): Promise<void> {
    await this.deviceRepository.update(
      { deviceToken: token },
      {
        isActive: false,
        invalidatedAt: new Date(),
      },
    );
  }

  async getUserDevices(userId: string, activeOnly: boolean = true): Promise<UserDevice[]> {
    const where: any = { userId };
    if (activeOnly) {
      where.isActive = true;
    }

    return this.deviceRepository.find({
      where,
      order: { lastActiveAt: 'DESC' },
    });
  }
}
