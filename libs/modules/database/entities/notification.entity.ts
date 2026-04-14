import { User } from '@modules/database/entities/user.entity';
import { NotificationCategory, NotificationChannel, NotificationStatus } from '@shared/enums/notification.enum';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('notifications')
@Index(['userId', 'status'])
@Index(['userId', 'channel'])
@Index(['userId', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, (user) => user.notifications)
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  @Index()
  userId: string;

  @Column({
    type: 'enum',
    enum: NotificationChannel,
  })
  channel: NotificationChannel;

  @Column({
    type: 'enum',
    enum: NotificationStatus,
    default: NotificationStatus.PENDING,
  })
  status: NotificationStatus;

  @Column({
    type: 'enum',
    enum: NotificationCategory,
  })
  category: NotificationCategory;

  @Column()
  title: string;

  @Column('text')
  content: string;

  @Column({ nullable: true })
  actionUrl: string;

  @Column({ type: 'json', nullable: true })
  metadata: any;

  @Column({ nullable: true })
  externalId: string;

  @Column({ nullable: true })
  errorMessage: string;


  @Column({ type: 'simple-array', nullable: true })
  targetedDeviceIds: string[];

  // Statistics for multi-device delivery
  @Column({ type: 'json', nullable: true })
  deliveryStats: {
    totalTargeted: number;
    successful: number;
    failed: number;
    pending?: number;
  };

  @CreateDateColumn()
  createdAt: Date;

  @Column({ nullable: true })
  sentAt: Date;

  @Column({ nullable: true })
  deliveredAt: Date;

  @Column({ nullable: true })
  readAt: Date;
}
