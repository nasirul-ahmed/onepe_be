import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import { MoreThan, Repository } from 'typeorm';
import { CMSUser } from '../entities/cms-user.entity';

export interface CreateCMSUserDto {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: CMSRole;
  status: CMSStatus;
}

@Injectable()
export class CMSUsersService {
  constructor(
    @InjectRepository(CMSUser)
    private readonly cmsUsersRepository: Repository<CMSUser>,
  ) {}

  async findByEmail(email: string): Promise<CMSUser | null> {
    return this.cmsUsersRepository.findOne({ where: { email } });
  }

  async findById(id: string): Promise<CMSUser | null> {
    return this.cmsUsersRepository.findOne({ where: { id } });
  }

  async createCMSUser(userData: CreateCMSUserDto): Promise<CMSUser> {
    const cmsUser = this.cmsUsersRepository.create(userData);
    return this.cmsUsersRepository.save(cmsUser);
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.cmsUsersRepository.update(userId, {
      lastLogin: new Date(),
    });
  }

  async updateRole(userId: string, role: CMSRole): Promise<CMSUser> {
    const cmsUser = await this.findById(userId);

    if (!cmsUser) {
      throw new Error('CMS User not found');
    }

    cmsUser.role = role;
    return this.cmsUsersRepository.save(cmsUser);
  }

  async updateStatus(userId: string, status: CMSStatus): Promise<CMSUser> {
    const cmsUser = await this.findById(userId);

    if (!cmsUser) {
      throw new Error('CMS User not found');
    }

    cmsUser.status = status;
    return this.cmsUsersRepository.save(cmsUser);
  }

  async getAllCMSUsers(): Promise<CMSUser[]> {
    return this.cmsUsersRepository.find({
      select: ['id', 'firstName', 'lastName', 'email', 'role', 'status', 'createdAt', 'lastLogin'],
    });
  }

  async getStats() {
    const date = new Date();
    const thirtyDaysAgo = new Date(date.getDate() - 30);
    const sevenDaysAgo = new Date(date.getDate() - 7);

    const [totalCMSUsers, activeCMSUsers, recentCMSRegistrations] = await Promise.all([
      this.cmsUsersRepository.count(),
      this.cmsUsersRepository.count({
        where: {
          lastLogin: MoreThan(thirtyDaysAgo),
        },
      }),
      this.cmsUsersRepository.count({
        where: {
          createdAt: MoreThan(sevenDaysAgo),
        },
      }),
    ]);

    return {
      totalCMSUsers,
      activeCMSUsers,
      recentCMSRegistrations,
      lastUpdated: new Date().toISOString(),
    };
  }
}
