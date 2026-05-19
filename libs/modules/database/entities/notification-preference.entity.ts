// import { User } from '@modules/database/entities/user.entity';
// import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
// import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';

// @Entity('notification_preferences')
// @Unique(['userId', 'category', 'channel'])
// export class NotificationPreference {
//   @PrimaryGeneratedColumn('uuid')
//   id: string;

//   @JoinColumn({ name: 'userId' })
//   user: User;

//   @Column()
//   userId: string;

//   @Column({
//     type: 'enum',
//     enum: NotificationCategory,
//   })
//   category: NotificationCategory;

//   @Column({
//     type: 'enum',
//     enum: NotificationChannel,
//   })
//   channel: NotificationChannel;

//   @Column({ default: true })
//   enabled: boolean;

//   @Column({ type: 'jsonb', nullable: true })
//   options: Record<string, unknown>;
// }
