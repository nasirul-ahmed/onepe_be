import { UserPreference } from '@modules/database/entities/user-preferences.entity';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AddContactDto, UpdateContactDto, UpdateUserPreferenceDto } from '../../dtos/user-preference.dto';
import { Contact } from './interfaces/contact.interface';

@Injectable()
export class UserPreferenceService {
  constructor(
    private readonly monitor: MonitoringService,
    @InjectRepository(UserPreference) private readonly userPrefRepo: Repository<UserPreference>,
  ) {}

  // ============================================
  // Core
  // ============================================

  async getOrCreate(userId: string): Promise<UserPreference> {
    let pref = await this.userPrefRepo.findOne({ where: { userId } });

    if (!pref) {
      pref = this.userPrefRepo.create({ userId });
      await this.userPrefRepo.save(pref);
    }

    return pref;
  }

  // Input is validated by the controller's ValidationPipe (UpdateUserPreferenceDto, unknown fields rejected).
  async update(userId: string, updates: UpdateUserPreferenceDto): Promise<UserPreference> {
    // Clients send `theme`; the column is `userPreferredTheme`. Copy only defined fields onto the entity.
    const { theme, ...rest } = updates;
    const parsed: Partial<UserPreference> = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    );
    if (theme !== undefined) parsed.userPreferredTheme = theme;

    if (Object.keys(parsed).length === 0) {
      return this.getOrCreate(userId);
    }

    const pref = await this.getOrCreate(userId);

    // For notificationPreferences — deep merge
    if (parsed.notificationPreferences) {
      parsed.notificationPreferences = {
        channels: {
          ...pref.notificationPreferences.channels,
          ...parsed.notificationPreferences.channels,
        },
        categories: {
          ...pref.notificationPreferences.categories,
          ...parsed.notificationPreferences.categories,
        },
      };
    }

    Object.assign(pref, parsed);
    await this.userPrefRepo.save(pref);

    this.monitor.info(`Preferences updated for user ${userId}`, {
      context: 'UserPreference.update',
      data: Object.keys(parsed),
    });

    return pref;
  }

  // ============================================
  // Contact Helpers
  // ============================================

  async addContact(userId: string, contact: AddContactDto): Promise<UserPreference> {
    const pref = await this.getOrCreate(userId);

    const exists = pref.savedContacts.find((c) => c.phone === contact.phone);

    if (exists) return pref;

    pref.savedContacts.push({ ...contact, timestamp: Date.now() });
    await this.userPrefRepo.save(pref);

    return pref;
  }

  async updateContact(userId: string, phone: string, updates: UpdateContactDto): Promise<UserPreference> {
    const pref = await this.getOrCreate(userId);

    const index = pref.savedContacts.findIndex((c) => c.phone === phone);
    if (index === -1) {
      return await this.addContact(userId, { ...updates, phone });
    }

    pref.savedContacts[index] = { ...pref.savedContacts[index], ...updates };
    await this.userPrefRepo.save(pref);

    return pref;
  }

  async removeContact(userId: string, phone: string): Promise<UserPreference> {
    const pref = await this.getOrCreate(userId);
    pref.savedContacts = pref.savedContacts.filter((c) => c.phone !== phone);
    await this.userPrefRepo.save(pref);
    return pref;
  }

  async getDueContacts(userId: string): Promise<Contact[]> {
    const pref = await this.getOrCreate(userId);
    return pref.savedContacts.filter((c) => c.isDue);
  }

  // ============================================
  // Notification Check
  // ============================================
  async shouldSendNotification(userId: string, category: string, channel: string): Promise<boolean> {
    const pref = await this.getOrCreate(userId);
    const { channels, categories } = pref.notificationPreferences;
    return channels[channel] !== false && categories[category] !== false;
  }
}
