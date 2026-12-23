import { SessionRevokeReason } from '@modules/database/entities/user-session.entity';
import { MonitoringService } from '@monitoring';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthMethod, UserRole, UserStatus } from '@shared/enums/user-enums';
import { Repository } from 'typeorm';
import { User } from '../database/entities/user.entity';
import { SessionService } from '../session/session.service';
import { WalletService } from '../wallet/wallet.service';

@Injectable()
export class UsersService {
  constructor(
    private walletService: WalletService,
    private readonly monitor: MonitoringService,
    private readonly sessionService: SessionService,
    @InjectRepository(User) private usersRepository: Repository<User>,
  ) {}

  /** The user and their wallet are created in one transaction: a user without a wallet can never top up or pay. */
  async createWithPhone(phone: string): Promise<User> {
    return this.usersRepository.manager.transaction(async (manager) => {
      const users = manager.getRepository(User);
      const savedUser = await users.save(
        users.create({ phone, authMethod: AuthMethod.MOBILE, status: UserStatus.PENDING_VERIFICATION }),
      );
      await this.walletService.createWallet(savedUser.id, manager);
      return savedUser;
    });
  }

  async findByPhone(phone: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { phone } });
  }

  async findById(id: string, select?: string[]): Promise<User | null> {
    const query: any = { where: { id } };

    if (select?.length > 0) {
      query['select'] = select;
    }

    return this.usersRepository.findOne(query);
  }

  async updateLastActivity(userId: string): Promise<void> {
    await this.usersRepository.update(userId, {
      lastLogin: new Date(),
    });
  }

  async updatePhoneVerification(userId: string, status: UserStatus): Promise<void> {
    await this.usersRepository.update(userId, {
      status: status,
    });
  }

  async updateStatus(userId: string, status: UserStatus): Promise<User> {
    const user = await this.findById(userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    user.status = status;
    const saved = await this.usersRepository.save(user);

    // Auth trusts any live session (AuthContextGuard), so blocking a user must end their sessions.
    if (status === UserStatus.SUSPENDED || status === UserStatus.INACTIVE) {
      await this.sessionService.revokeAll(userId, SessionRevokeReason.USER_BLOCKED);
    }

    return saved;
  }

  async updateProfile(userId: string, updateData: Partial<User>): Promise<User> {
    const user = await this.findById(userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    Object.assign(user, updateData);
    return this.usersRepository.save(user);
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email } });
  }

  // async validatePassword(userId: string, password: string): Promise<boolean> {
  //   const user = await this.findById(userId);

  //   if (!user || !user.password) {
  //     return false;
  //   }

  //   return bcrypt.compare(password, user.password);
  // }

  // async updateEmailVerification(userId: string, verified: boolean): Promise<void> {
  //   await this.usersRepository.update(userId, {
  //     emailVerified: verified,
  //   });
  // }

  // async changeAuthMethod(userId: string, authMethod: AuthMethod): Promise<User> {
  //   const user = await this.findById(userId);

  //   if (!user) {
  //     throw new NotFoundException('User not found');
  //   }

  //   // Validate the change
  //   if (authMethod === AuthMethod.EMAIL && !user.email) {
  //     throw new BadRequestException('Email is required for email authentication');
  //   }

  //   if (authMethod === AuthMethod.MOBILE && !user.phone) {
  //     throw new BadRequestException('Phone is required for mobile authentication');
  //   }

  //   if (authMethod === AuthMethod.BOTH && (!user.email || !user.phone)) {
  //     throw new BadRequestException('Both email and phone are required for dual authentication');
  //   }

  //   user.authMethod = authMethod;
  //   return this.usersRepository.save(user);
  // }

  async updateRole(userId: string, role: UserRole): Promise<User> {
    const user = await this.findById(userId);

    if (!user) {
      throw new Error('User not found');
    }

    user.role = role;
    return this.usersRepository.save(user);
  }

  async createUser(userData: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    status: UserStatus;
    authMethod: AuthMethod;
    emailVerified: boolean;
  }): Promise<User> {
    const user = this.usersRepository.create(userData);
    return this.usersRepository.save(user);
  }
}
