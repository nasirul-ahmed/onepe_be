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
import { EmailService } from './channels/email.service';
import { PushService } from './channels/push.service';
import { SmsService } from './channels/sms.service';
import { NotificationChannelInterface } from './interfaces/notification.interface';
import { NotificationQueueService } from './queues/notification-queue.service';

@Injectable()
export class NotificationService {
  private readonly channels: Map<NotificationChannel, NotificationChannelInterface> = new Map();

  constructor(
    private monitor: MonitoringService,
    private readonly pushService: PushService,
    private readonly emailService: EmailService,
    private readonly smsService: SmsService,
    private readonly eventEmitter: EventEmitter2,
    private readonly queueService: NotificationQueueService,
    @Inject(forwardRef(() => UsersService)) private readonly usersService: UsersService,
    @InjectRepository(Notification) private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(NotificationPreference) private readonly preferenceRepository: Repository<NotificationPreference>,
  ) {
    this.channels.set(NotificationChannel.PUSH, this.pushService);
    this.channels.set(NotificationChannel.EMAIL, this.emailService);
    this.channels.set(NotificationChannel.SMS, this.smsService);
  }

  async sendNotification(payload: NotificationPayload): Promise<Notification> {
    // Get user to check notification preferences
    const user = await this.usersService.findById(payload.userId);
    if (!user) {
      throw new Error(`User ${payload.userId} not found`);
    }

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
    const notification = this.notificationRepository.create({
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
    return this.sendViaChannel(notification);
  }

  /**
   * Direct send without queuing (used by queue processor)
   */
  async sendNotificationDirect(payload: NotificationPayload): Promise<Notification> {
    const notification = this.notificationRepository.create({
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
    return this.sendViaChannel(notification);
  }

  private async sendViaChannel(notification: Notification): Promise<Notification> {
    try {
      const channel = this.channels.get(notification.channel);
      if (!channel) {
        throw new BadRequestException(`Unsupported notification channel: ${notification.channel}`);
      }

      const success = await channel.send(notification);

      if (success) {
        notification.status = NotificationStatus.SENT;
        notification.sentAt = new Date();
        this.eventEmitter.emit('notification.sent', {
          notificationId: notification.id,
          channel: notification.channel,
          userId: notification.userId,
        });
      } else {
        notification.status = NotificationStatus.FAILED;
        notification.errorMessage = 'Failed to send notification';
        this.eventEmitter.emit('notification.failed', {
          notificationId: notification.id,
          channel: notification.channel,
          userId: notification.userId,
          error: 'Failed to send notification',
        });
      }

      await this.notificationRepository.save(notification);
      return notification;
    } catch (error: any) {
      notification.status = NotificationStatus.FAILED;
      notification.errorMessage = error.message;
      await this.notificationRepository.save(notification);

      this.eventEmitter.emit('notification.failed', {
        notificationId: notification.id,
        channel: notification.channel,
        userId: notification.userId,
        error: error.message,
      });

      throw error;
    }
  }

  async sendToMultipleUsers(userIds: string[], payload: Omit<NotificationPayload, 'userId'>): Promise<{ queued: boolean; jobId?: string }> {
    if (userIds.length === 0) {
      return { queued: false };
    }

    // For large user sets, queue the job for background processing
    if (userIds.length > 50) {
      const job = await this.queueService.queueBulkNotification(userIds, payload);
      return { queued: true, jobId: job.id?.toString() };
    }

    // For small sets, process directly
    const notifications: Notification[] = [];
    for (const userId of userIds) {
      try {
        const notification = await this.sendNotification({ ...payload, userId });
        notifications.push(notification);
      } catch (error: any) {
        this.monitor.error(`Failed to send notification to user ${userId}: ${error.message}`);
      }
    }
    return { queued: false };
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
