import { NotificationPreference } from '@modules/database/entities/notification-preference.entity';
import { Notification } from '@modules/database/entities/notification.entity';
import { UsersService } from '@modules/users/users.service';
import { MonitoringService } from '@monitoring';
import { BadRequestException, Inject, Injectable, forwardRef } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { NotificationCategory, NotificationChannel, NotificationStatus } from '@shared/enums/notification.enum';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { In, Repository } from 'typeorm';
import { PushService } from './channels/push/push.service';
import { NotificationChannelInterface } from './interfaces/notification.interface';
import { NotificationQueueService } from './queues/notification-queue.service';

@Injectable()
export class NotificationService {
  private readonly channels: Map<NotificationChannel, NotificationChannelInterface> = new Map();

  constructor(
    private monitor: MonitoringService,
    private readonly pushService: PushService,
    private readonly eventEmitter: EventEmitter2,
    private readonly queueService: NotificationQueueService,
    @Inject(forwardRef(() => UsersService)) private readonly usersService: UsersService,
    @InjectRepository(Notification) private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(NotificationPreference) private readonly preferenceRepository: Repository<NotificationPreference>,
  ) {
    this.channels.set(NotificationChannel.PUSH, this.pushService);
  }

  async sendNotification(payload: NotificationPayload): Promise<Notification> {

    console.log('Sending notification with payload:', payload);
    // For single notifications, queue them for better performance
    const job = await this.queueService.queueSingleNotification(payload);

    // Create a pending notification record immediately for tracking
    const notification = this.notificationRepository.create({
      userId: payload.userId,
      channel: payload.channel,
      category: payload.category,
      title: payload.title,
      content: payload.content,
      actionUrl: payload.actionUrl,
      metadata: { ...payload.metadata, jobId: job.id },
      status: NotificationStatus.PENDING,
    });

    return this.notificationRepository.save(notification);
  }

  /**
   * Direct notification sending without queue (used by queue processor)
   */
  async sendNotificationDirect(payload: NotificationPayload): Promise<Notification> {
    this.monitor.info(`Processing notification for user ${payload.userId} via channel ${payload.channel}`, {
      data: payload,
    });
    // Get user to check notification preferences
    const user = await this.usersService.findById(payload.userId);

    if (!user) {
      throw new Error(`User ${payload.userId} not found`);
    }

    // Check if user has disabled this type of notification
    // if (!user.canReceiveNotification(payload.channel, payload.category)) {
    //   this.monitor.info(`User ${payload.userId} has disabled ${payload.channel} notifications for ${payload.category}`);
    //   throw new BadRequestException(`Notification channel ${payload.channel} is disabled for user ${payload.userId}`);
    // }

    // Check user preferences
    const preference = await this.preferenceRepository.findOne({
      where: {
        userId: payload.userId,
        category: payload.category,
        channel: payload.channel,
      },
    });

    if (preference && !preference.enabled) {
      throw new Error(`Notification channel ${payload.channel} is disabled for user ${payload.userId}`);
    }

    // Create notification record
    const notification: Notification = this.notificationRepository.create({
      userId: payload.userId,
      channel: payload.channel,
      category: payload.category,
      title: payload.title,
      content: payload.content,
      actionUrl: payload.actionUrl,
      metadata: payload.metadata,
      status: NotificationStatus.PENDING,
    });

    await this.notificationRepository.save(notification);

    try {
      // Get channel implementation
      const channel = this.channels.get(payload.channel);
      if (!channel) {
        throw new BadRequestException(`Unsupported notification channel: ${payload.channel}`);
      }

      // Validate payload
      if (!channel.validatePayload(payload)) {
        throw new BadRequestException(`Invalid payload for channel: ${payload.channel}`);
      }

      // Send notification
      const success = await channel.send(notification);

      if (success) {
        notification.status = NotificationStatus.SENT;
        notification.sentAt = new Date();
      } else {
        notification.status = NotificationStatus.FAILED;
        notification.errorMessage = 'Failed to send notification';
      }

      await this.notificationRepository.save(notification);

      // Emit event
      if (success) {
        this.eventEmitter.emit('notification.sent', {
          notificationId: notification.id,
          channel: payload.channel,
          userId: payload.userId,
        });
      } else {
        this.eventEmitter.emit('notification.failed', {
          notificationId: notification.id,
          channel: payload.channel,
          userId: payload.userId,
          error: 'Failed to send notification',
        });
      }

      return notification;
    } catch (error) {
      notification.status = NotificationStatus.FAILED;
      notification.errorMessage = error.message;
      await this.notificationRepository.save(notification);

      this.eventEmitter.emit('notification.failed', {
        notificationId: notification.id,
        channel: payload.channel,
        userId: payload.userId,
        error: error.message,
      });

      throw error;
    }
  }

  async sendBulkNotifications(payloads: NotificationPayload[]): Promise<Notification[]> {
    // For small batches, process directly
    if (payloads.length <= 50) {
      const results: Notification[] = [];
      for (const payload of payloads) {
        try {
          const notification = await this.sendNotification(payload);
          results.push(notification);
        } catch (error) {
          this.monitor.error(`Failed to send notification: ${error.message}`, { error });
        }
      }
      return results;
    }

    // For larger batches, use queue
    const userIds = payloads.map((p) => p.userId);
    if (payloads.length > 0) {
      const basePayload = payloads[0];
      await this.queueService.queueBulkNotification(userIds, {
        channel: basePayload.channel,
        category: basePayload.category,
        title: basePayload.title,
        content: basePayload.content,
        actionUrl: basePayload.actionUrl,
        metadata: basePayload.metadata,
      });
    }

    // Return pending notification records
    const notifications = payloads.map((payload) =>
      this.notificationRepository.create({
        userId: payload.userId,
        channel: payload.channel,
        category: payload.category,
        title: payload.title,
        content: payload.content,
        actionUrl: payload.actionUrl,
        metadata: payload.metadata,
        status: NotificationStatus.PENDING,
      }),
    );

    return this.notificationRepository.save(notifications);
  }

  async sendToMultipleUsers(userIds: string[], payload: Omit<NotificationPayload, 'userId'>): Promise<Notification[]> {
    // For large user sets, use queue for better performance
    if (userIds.length > 50) {
      await this.queueService.queueBulkNotification(userIds, payload, { batchSize: 100 });

      // Return pending notification records
      const notifications = userIds.map((userId) =>
        this.notificationRepository.create({
          userId,
          channel: payload.channel,
          category: payload.category,
          title: payload.title,
          content: payload.content,
          actionUrl: payload.actionUrl,
          metadata: payload.metadata,
          status: NotificationStatus.PENDING,
        }),
      );

      return this.notificationRepository.save(notifications);
    }

    // For smaller sets, process directly
    const notifications: Notification[] = [];
    for (const userId of userIds) {
      try {
        const userPayload: NotificationPayload = { ...payload, userId };
        const notification = await this.sendNotification(userPayload);
        notifications.push(notification);
      } catch (error) {
        this.monitor.error(`Failed to send notification to user ${userId}: ${error.message}`);
      }
    }

    return notifications;
  }

  /**
   * Send broadcast notification to all active users (queued)
   */
  async sendBroadcastNotification(payload: Omit<NotificationPayload, 'userId'>): Promise<{ jobId: string }> {
    const job = await this.queueService.queueBroadcastNotification(payload, 10); // High priority
    return { jobId: job.id?.toString() || 'unknown' };
  }

  /**
   * Get queue statistics
   */
  async getQueueStats() {
    return this.queueService.getQueueStats();
  }

  async getUserNotifications(
    userId: string,
    page: number = 1,
    limit: number = 20,
    channel?: NotificationChannel,
    category?: NotificationCategory,
  ): Promise<PaginatedResponseDto<Notification>> {
    const skip = (page - 1) * limit;
    const where: any = { userId };

    if (channel) {
      where.channel = channel;
    }

    if (category) {
      where.category = category;
    }

    const [notifications, total] = await this.notificationRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    return {
      data: notifications,
      meta: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasPrevious: page > 1,
        hasNext: page < Math.ceil(total / limit),
      },
    };
  }

  async markAsRead(notificationId: string, userId: string): Promise<Notification> {
    const notification = await this.notificationRepository.findOne({
      where: { id: notificationId, userId },
    });

    if (!notification) {
      throw new BadRequestException('Notification not found');
    }

    notification.status = NotificationStatus.READ;
    notification.readAt = new Date();

    return this.notificationRepository.save(notification);
  }

  async markAllAsRead(userId: string): Promise<void> {
    await this.notificationRepository.update(
      { userId, status: In([NotificationStatus.SENT, NotificationStatus.DELIVERED]) },
      { status: NotificationStatus.READ, readAt: new Date() },
    );
  }

  async getUserPreferences(userId: string): Promise<NotificationPreference[]> {
    return this.preferenceRepository.find({
      where: { userId },
      order: { category: 'ASC', channel: 'ASC' },
    });
  }

  async updateUserPreferences(
    userId: string,
    updates: Array<{ category: NotificationCategory; channel: NotificationChannel; enabled: boolean }>,
  ): Promise<NotificationPreference[]> {
    const results: NotificationPreference[] = [];

    for (const update of updates) {
      let preference = await this.preferenceRepository.findOne({
        where: {
          userId,
          category: update.category,
          channel: update.channel,
        },
      });

      if (!preference) {
        preference = this.preferenceRepository.create({
          userId,
          category: update.category,
          channel: update.channel,
          enabled: update.enabled,
        });
      } else {
        preference.enabled = update.enabled;
      }

      await this.preferenceRepository.save(preference);
      results.push(preference);
    }

    return results;
  }

  async getNotificationStats(userId: string) {
    const stats = await this.notificationRepository
      .createQueryBuilder('notification')
      .select('notification.channel', 'channel')
      .addSelect('notification.status', 'status')
      .addSelect('COUNT(notification.id)', 'count')
      .where('notification.userId = :userId', { userId })
      .groupBy('notification.channel')
      .addGroupBy('notification.status')
      .getRawMany();

    return stats;
  }
}
