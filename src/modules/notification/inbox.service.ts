import { Paginated } from '@modules/database/database.service';
import { Notification } from '@modules/database/entities/notification.entity';
import { ServiceType } from '@modules/database/entities/service-order.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { NotificationCategory, NotificationChannel, NotificationStatus } from '@shared/enums/notification.enum';
import { Repository } from 'typeorm';

/** The order a notification is about, so the app can open its page. */
export interface InboxOrder {
  id: string;
  serviceSlug?: string;
  serviceType: ServiceType;
}

export interface InboxMessage {
  userId: string;
  category: NotificationCategory;
  title: string;
  content: string;
  order?: InboxOrder;
}

export interface InboxItem {
  id: string;
  category: NotificationCategory;
  title: string;
  content: string;
  order: InboxOrder | null;
  isRead: boolean;
  createdAt: Date;
}

/**
 * The notifications page of the app: rows of the in_app channel. Push, SMS and email rows are delivery records of the
 * same news, so they are never listed here.
 */
@Injectable()
export class InboxService {
  constructor(@InjectRepository(Notification) private readonly notifications: Repository<Notification>) {}

  async add({ order, ...message }: InboxMessage): Promise<void> {
    await this.notifications.insert({
      ...message,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.SENT,
      sentAt: new Date(),
      metadata: order ? { order: { ...order } } : undefined,
    });
  }

  async list(userId: string, page: number, limit: number): Promise<Paginated<InboxItem>> {
    const [rows, totalItems] = await this.notifications.findAndCount({
      where: { userId, channel: NotificationChannel.IN_APP },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const totalPages = Math.ceil(totalItems / limit);
    return { items: rows.map(toItem), totalItems, totalPages, morePages: page < totalPages };
  }

  countUnread(userId: string): Promise<number> {
    return this.notifications.countBy({
      userId,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.SENT,
    });
  }

  /**
   * Marks this notification and all older ones as read. One that arrived after the user loaded the list stays unread.
   * Another user's id matches nothing.
   */
  async markReadUpTo(userId: string, notificationId: string): Promise<void> {
    await this.notifications
      .createQueryBuilder()
      .update()
      .set({ status: NotificationStatus.READ, readAt: new Date() })
      .where('"userId" = :userId AND channel = :channel AND status = :unread', {
        userId,
        channel: NotificationChannel.IN_APP,
        unread: NotificationStatus.SENT,
      })
      // Compared inside Postgres: a JS date would lose the microseconds and miss the newest row.
      .andWhere(
        '"createdAt" <= (SELECT n."createdAt" FROM notifications n WHERE n.id = :notificationId AND n."userId" = :userId)',
        { notificationId },
      )
      .execute();
  }
}

function toItem({ id, category, title, content, metadata, status, createdAt }: Notification): InboxItem {
  return {
    id,
    category,
    title,
    content,
    order: (metadata?.order as InboxOrder | undefined) ?? null,
    isRead: status === NotificationStatus.READ,
    createdAt,
  };
}
