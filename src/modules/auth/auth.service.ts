import { ASYNC_STORAGE, asyncLocalStorage } from '@core/async-storage';
import { User } from '@modules/database/entities/user.entity';
import { JWTService } from '@modules/jwt/jwt.service';
import { SessionService } from '@modules/session/session.service';
import { MonitoringService } from '@monitoring';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE } from '@shared/constants';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { OtpType } from '@shared/enums/otp-type.enum';
import { UserRole, UserStatus } from '@shared/enums/user-enums';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { generateUUid } from '@shared/helpers/utils';
import { AuthUser } from '@shared/interfaces/AuthUser';
import { ISession } from '@shared/interfaces/ISession';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { UsersService } from '../users/users.service';
import { composeRefreshToken, parseRefreshToken } from './refresh-token';
import { OTPService } from './services/otp.service';

@Injectable()
export class AuthService {
  private readonly SESSION_TTL = 30 * 24 * 60 * 60; // 30 days in seconds
  constructor(
    private readonly monitor: MonitoringService,
    private readonly usersService: UsersService,
    private readonly jwtService: JWTService,
    private readonly otpService: OTPService,
    private readonly sessionService: SessionService,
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

      await this.otpService.generateOTP(phone, type, user.id);

      // we can use async storage to get user details in the processor and send notification instead of passing user details in the job data, we can optimize this in future

      const meta = asyncLocalStorage.getStore()?.get(ASYNC_STORAGE);

      // Queue a security alert notification
      await this.notificationQueue.add('single-notification', {
        type: NotificationJobType.SINGLE,
        payload: {
          userId: user.id,
          channel: NotificationChannel.PUSH,
          category: NotificationCategory.SECURITY,
          title: 'Login Alert',
          content: `Your account was accessed using ${type === OtpType.LOGIN ? 'mobile login' : 'OTP verification'}. If this was not you, please secure your account immediately.`,
          metadata: {
            method: type === OtpType.LOGIN ? 'mobile_login' : 'otp_verification',
            requestId: meta?.requestId,
          },
        } as NotificationPayload,
      });

      this.monitor.info(`Notification queued for OTP request for user ${user.id} and phone ${phone}`);

      // The OTP is never returned to the caller: anyone who can reach this unauthenticated route would
      // otherwise be able to log in as any phone number. Outside production OTPService stores the fixed
      // code '123456'; in production delivery depends on an SMS provider, which is not integrated yet.
      return { message: 'OTP sent successfully' };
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

    const { fingerprint, ...meta } = asyncLocalStorage.getStore()?.get(ASYNC_STORAGE);

    const existingSessions: ISession[] = await this.sessionService.getAllActiveSessions(user.id);
    const knownDevices = existingSessions.filter((s) => s.deviceInfo.fingerprint === fingerprint);

    const isNewDevice = knownDevices.length === 0;

    if (isNewDevice && existingSessions.length > 0) {
      // notify user's about suspicious activity on their acc
      await this.notificationQueue.add('single-notification', {
        type: NotificationJobType.SINGLE,
        payload: {
          userId: user.id,
          channel: NotificationChannel.PUSH,
          category: NotificationCategory.SECURITY,
          title: 'New Device Login Detected',
          content: `Your account was accessed from a new ${meta.platform} device. If this wasn't you, please secure your account immediately.`,
          metadata: {
            method: 'mobile_login',
            requestId: meta.requestId,
            deviceFingerprint: fingerprint,
            devicePlatform: meta.platform,
            ip: meta.ip,
            timestamp: new Date().toISOString(),
          },
        } as NotificationPayload,
      });

      this.monitor.warn(`New device login for user ${user.id}: ${fingerprint}`);

      // For Security purpose: Revoking all existing sessions on new device
      await this.sessionService.revokeAll(user.id);
    }

    const sessionId = generateUUid();

    const sessionData: ISession = {
      userId: user.id,
      sessionId,
      role: user.role,
      phone: user.phone,
      tokenVersion: user.tokenVersion,
      createdAt: Date.now(),
      deviceInfo: {
        ip: meta.ip,
        platform: meta.platform,
        fingerprint: fingerprint,
        userAgent: meta.userAgent?.substring(0, 200),
      },
    };

    await this.sessionService.create(sessionData, this.SESSION_TTL);

    if (user.status === UserStatus.PENDING_VERIFICATION) {
      await this.usersService.updateStatus(user.id, UserStatus.ACTIVE);
    }

    await this.usersService.updateLastActivity(user.id);

    const payload: AuthUser = {
      id: user.id,
      sessionId,
      role: user.role,
      phone: user.phone,
      isAdmin: user.role === UserRole.CMS,
    };

    return {
      access_token: this.jwtService.generateToken(payload),
      refresh_token: composeRefreshToken(user.id, sessionId),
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

  /**
   * Issues a new access token for a live session. The refresh token (`userId.sessionId`) is all that is needed.
   * Every failure is a 401 with one code, so a caller learns nothing about which check failed.
   */
  async refreshToken(refreshToken: string) {
    const parsed = parseRefreshToken(refreshToken);
    const session = parsed ? await this.sessionService.get(parsed.userId, parsed.sessionId) : null;

    if (!parsed || !session || session.userId !== parsed.userId || session.sessionId !== parsed.sessionId) {
      throw this.refreshRejected('Session expired or revoked');
    }

    const user = await this.userRepository.findOne({
      where: { id: session.userId },
      select: ['id', 'tokenVersion', 'role', 'phone'],
    });

    if (!user || user.tokenVersion !== session.tokenVersion) {
      await this.sessionService.revoke(session.userId, session.sessionId);
      throw this.refreshRejected('Session invalidated');
    }

    const newPayload: AuthUser = {
      id: user.id,
      sessionId: session.sessionId,
      role: user.role,
      phone: user.phone,
      isAdmin: user.role === UserRole.CMS,
    };

    return {
      access_token: this.jwtService.generateToken(newPayload),
      refresh_token: composeRefreshToken(user.id, session.sessionId),
    };
  }

  private refreshRejected(message: string): NotAuthenticatedClientError {
    return new NotAuthenticatedClientError({
      context: 'AuthService.refreshToken',
      message,
      code: ErrorCodes.REFRESH_TOKEN_EXPIRED,
    });
  }

  async logout(userId: string, sessionId: string) {
    await this.sessionService.revoke(userId, sessionId);
    this.monitor.info(`User ${userId} logged out`);
  }

  async logoutAllDevices(userId: string) {
    await this.userRepository.increment({ id: userId }, 'tokenVersion', 1);
    await this.sessionService.revokeAll(userId);
  }
}
