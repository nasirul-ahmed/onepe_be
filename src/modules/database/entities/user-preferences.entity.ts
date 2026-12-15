import { Contact } from '@modules/users/interfaces/contact.interface';
import { getDefaultNotificationPreferences } from '@shared/helpers/notification-defaults';
import { NotificationPreference } from '@shared/interfaces/NotificationPreference';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('user_preferences')
export class UserPreference {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  @Index()
  userId: string;

  @Column({ type: 'jsonb', default: [] })
  savedContacts: Contact[];
  @Column({
    type: 'jsonb',
    default: getDefaultNotificationPreferences(),
  })
  notificationPreferences: NotificationPreference;

  @Column({ default: 'en' })
  preferredLanguage: string;

  @Column({ default: 'INR' })
  preferredCurrency: string;

  @Column({ type: 'enum', enum: ['light', 'dark'], default: "light" })
  userPreferredTheme: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
