import { User } from '@modules/database/entities/user.entity';
import { JWTService } from '@modules/jwt/jwt.service';
import { LocalCacheService } from '@modules/local-cache/localCache.service';
import { MonitoringService } from '@monitoring';
import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import { NOTIFICATION_QUEUE } from '@shared/constants';
import { ErrorCodes } from '@shared/constants/error-codes';
import { OtpType } from '@shared/enums/otp-type.enum';
import { AuthMethod, UserStatus } from '@shared/enums/user-enums';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import * as bcrypt from 'bcrypt';
import { Queue } from 'bullmq';
import { ASYNC_STORAGE, asyncLocalStorage } from 'core/async-storage';
import { Repository } from 'typeorm';
import { UsersService } from '../users/users.service';
import { OTPService } from './services/otp.service';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthUser } from '@shared/interfaces/AuthUser';

@Injectable()
export class AuthService {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly usersService: UsersService,
    private readonly jwtService: JWTService,
    private readonly otpService: OTPService,
    private readonly localCacheService: LocalCacheService,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
  ) {}

  async requestOTP(data: { phone: string; type: OtpType }) {
    try {
      const { phone, type } = data;

      let user = await this.usersService.findByPhone(phone);

      if (!user) {
        user = await this.usersService.createWithPhone(phone);
      }

      const otp = await this.otpService.generateOTP(phone, type, user.id);

      // we can use async storage to get user details in the processor and send notification instead of passing user details in the job data, we can optimize this in future

      const meta = asyncLocalStorage.getStore()?.get(ASYNC_STORAGE);

      // console.log('Async Storage Meta:', meta);

      // this.notificationQueue.add(NotificationJobName.SINGLE_NOTIFICATION, {
      //   type: NotificationJobType.SINGLE,
      //   payload: {
      //     userId: user.id,
      //     channel: NotificationChannel.PUSH,
      //     category: NotificationCategory.SECURITY,
      //     title: 'Login Alert',
      //     content: `Your account was accessed using ${type === OtpType.LOGIN ? 'mobile login' : 'OTP verification'}. If this was not you, please secure your account immediately.`,
      //     metadata: {
      //       method: type === OtpType.LOGIN ? 'mobile_login' : 'otp_verification',
      //       requestid: meta?.requestId,
      //       // ...meta,
      //     },
      //   },
      // });

      // await NotificationQueueHelper.queueBulkNotification(this.notificationQueue, ["41e2cbd5-a209-4979-9f89-4b7c4fb0a02c", "a4f1570c-d836-4a60-bcd5-5031334a9a4a"], {
      //   channel: NotificationChannel.PUSH,
      //   category: NotificationCategory.SECURITY,
      //   title: 'Login Successful',
      //   content: 'You have successfully logged in to your account.',
      //   metadata: { method: 'mobile_otp' },
      // });

      this.monitor.info(`Notification queued for OTP request for user ${user.id} and phone ${phone}`);

      return { message: 'OTP sent successfully', otp };
    } catch (error) {
      console.error('Error in requestOTP:', error);
      throw error;
    }
  }

  async verifyMobileOTP(verifyData: { phone: string; otp: string; type: OtpType }) {
    const { phone, otp, type } = verifyData;

    const isValid = await this.otpService.verifyOTP(phone, otp, type);

    if (!isValid) {
      throw new NotValidClientError({
        message: 'Invalid OTP',
        code: ErrorCodes.INVALID_CREDENTIALS,
        context: {},
      });
    }

    const user = await this.usersService.findByPhone(phone);

    if (!user) {
      throw new NotFoundClientError({
        message: 'User not found',
        code: ErrorCodes.UNAUTHORIZED,
        context: {},
      });
    }

    if (user.status === 'pending_verification') {
      await this.usersService.updateStatus(user.id, UserStatus.ACTIVE);
    }

    await this.usersService.updateLastActivity(user.id);

    const payload: AuthUser = {
      id: user.id,
      phone: user.phone,
      role: user.role,
      authMethod: AuthMethod.MOBILE,
    };

    const accessToken = this.jwtService.generateToken(payload);
    const refreshToken = this.jwtService.generateRefreshToken(payload);

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    };
  }

  async refreshTokens(oldRefreshToken: string) {
    try {
      const isBlacklisted = await this.isBlacklisted(oldRefreshToken);
      if (isBlacklisted) {
        throw new NotValidClientError({
          message: 'Token is blacklisted',
          code: ErrorCodes.TOKEN_BLACKLISTED,
          context: {},
        });
      }

      const payload = await this.jwtService.verifyRefreshToken(oldRefreshToken);

      const issuedAt = new Date(payload.iat * 1000);
      const daysSinceIssued = (Date.now() - issuedAt.getTime()) / (1000 * 60 * 60 * 24);

      if (daysSinceIssued > 30) {
        throw new Error('Token too old, please login again');
      }

      const user = await this.userRepository.findOne({ where: { id: payload.id } });

      if (!user || !user.refreshToken) {
        throw new Error('Invalid refresh token');
      }

      const isValid = await bcrypt.compare(oldRefreshToken, user.refreshToken);
      if (!isValid) {
        throw new Error('Invalid refresh token');
      }

      if (user.tokenVersion !== payload.tokenVersion) {
        throw new Error('Token version mismatch - user logged out from all devices');
      }

      const newPayload: AuthUser = {
        id: user.id,
        phone: user.phone,
        role: user.role,
        authMethod: AuthMethod.MOBILE,
        tokenVersion: user.tokenVersion,
      };

      const newAccessToken = this.jwtService.generateToken(newPayload);
      const newRefreshToken = this.jwtService.generateRefreshToken(newPayload);

      const hashedNewRefreshToken = await bcrypt.hash(newRefreshToken, 10);

      await this.userRepository.update({ id: user.id }, { refreshToken: hashedNewRefreshToken });

      return {
        access_token: newAccessToken,
        refresh_token: newRefreshToken,
      };
    } catch (error) {
      throw new Error('Invalid refresh token');
    }
  }

  async logout(refreshToken: string) {
    try {
      const payload = await this.jwtService.verifyRefreshToken(refreshToken);
      await this.userRepository.update({ id: payload.id }, { refreshToken: null });

      await this.localCacheService.setCache({
        key: `blacklist:${this.hashToken(refreshToken)}`,
        data: true,
        expire: 7 * 24 * 60 * 60, // 7 days in seconds
      });
    } catch (error) {
      throw new Error('Invalid refresh token');
    }
  }

  async isBlacklisted(refreshToken: string): Promise<boolean> {
    const hashedToken = this.hashToken(refreshToken);
    const result = await this.localCacheService.getCache(`blacklist:${hashedToken}`);
    return result !== null;
  }

  private hashToken(token: string): string {
    return Buffer.from(token).toString('base64').substring(0, 32);
  }
}
