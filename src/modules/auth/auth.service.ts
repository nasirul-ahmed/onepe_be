import { ASYNC_STORAGE, asyncLocalStorage } from '@core/async-storage';
import { SessionRevokeReason } from '@modules/database/entities/user-session.entity';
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
import { AuthUser } from '@shared/interfaces/AuthUser';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { UsersService } from '../users/users.service';
import { ClientInfo } from './client-info';
import { parseRefreshToken } from './refresh-token';
import { OTPService } from './services/otp.service';

@Injectable()
export class AuthService {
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

  async verifyMobileOTP(verifyData: { phone: string; otp: string; type: OtpType }, client: ClientInfo) {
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
    const deviceId = client.deviceId ?? fingerprint ?? null;

    const existingSessions = await this.sessionService.listActive(user.id);
    const isNewDevice = existingSessions.length > 0 && !existingSessions.some((s) => s.deviceId === deviceId);

    if (isNewDevice) {
      // Phase A decision: alert the user, but keep their other sessions. They can end them from the device list or
      // with "log out all devices"; signing every phone out on each web login doesn't fit months-long sessions.
      await this.notificationQueue.add('single-notification', {
        type: NotificationJobType.SINGLE,
        payload: {
          userId: user.id,
          channel: NotificationChannel.PUSH,
          category: NotificationCategory.SECURITY,
          title: 'New Device Login Detected',
          content: `Your account was accessed from a new ${client.native ? client.platform : 'web'} device. If this wasn't you, log out all devices from your profile.`,
          metadata: {
            method: 'mobile_login',
            requestId: meta.requestId,
            deviceFingerprint: fingerprint,
            devicePlatform: client.platform,
            ip: meta.ip,
            timestamp: new Date().toISOString(),
          },
        } as NotificationPayload,
      });

      this.monitor.warn(`New device login for user ${user.id} (${client.platform})`);
    }

    const { session, refreshToken } = await this.sessionService.create({
      userId: user.id,
      platform: client.platform,
      deviceId,
      deviceName: client.deviceName,
      appVersion: client.appVersion,
    });

    if (user.status === UserStatus.PENDING_VERIFICATION) {
      await this.usersService.updateStatus(user.id, UserStatus.ACTIVE);
    }

    await this.usersService.updateLastActivity(user.id);

    return {
      access_token: this.accessToken(user, session.id),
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

  /**
   * Rotates the refresh token: returns a new access token and a new refresh token, and the presented one stops working
   * (after a short grace window). Every failure is a 401 with one code, so a caller learns nothing about which check
   * failed.
   */
  async refreshToken(refreshToken: string, client: ClientInfo) {
    if (parseRefreshToken(refreshToken)) return this.upgradeLegacySession(refreshToken, client);

    const rotated = await this.sessionService.rotate(refreshToken);
    if (!('session' in rotated)) {
      if (rotated.reason === 'reuse_detected') {
        this.monitor.warn('Refresh token reused after rotation — session revoked', { context: 'AuthService' });
      }
      throw this.refreshRejected('Session expired or revoked');
    }

    const user = await this.activeUser(rotated.session.userId);
    if (!user) {
      await this.sessionService.revoke(rotated.session.userId, rotated.session.id, SessionRevokeReason.USER_BLOCKED);
      throw this.refreshRejected('Session invalidated');
    }

    return { access_token: this.accessToken(user, rotated.session.id), refresh_token: rotated.refreshToken };
  }

  /**
   * A2/A5: a pre-Phase-A `userId.sessionId` token whose Redis session is still live becomes a Postgres session with the
   * same id (so the caller's current access token keeps working), and the Redis session is deleted.
   */
  private async upgradeLegacySession(refreshToken: string, client: ClientInfo) {
    const parsed = parseRefreshToken(refreshToken)!;
    const legacy = await this.sessionService.getLegacy(parsed.userId, parsed.sessionId);
    if (!legacy || legacy.userId !== parsed.userId || legacy.sessionId !== parsed.sessionId) {
      throw this.refreshRejected('Session expired or revoked');
    }

    const user = await this.activeUser(legacy.userId);
    if (!user || user.tokenVersion !== legacy.tokenVersion) {
      await this.sessionService.deleteLegacy(legacy.userId, legacy.sessionId);
      throw this.refreshRejected('Session invalidated');
    }

    // Delete first: of two concurrent upgrades only one can then find the Redis session... and the insert's primary
    // key stops the other if both read it before the delete.
    await this.sessionService.deleteLegacy(legacy.userId, legacy.sessionId);
    let created: Awaited<ReturnType<SessionService['create']>>;
    try {
      created = await this.sessionService.create({
        id: legacy.sessionId,
        userId: legacy.userId,
        platform: client.platform,
        deviceId: client.deviceId ?? legacy.deviceInfo?.fingerprint ?? null,
        deviceName: client.deviceName,
        appVersion: client.appVersion,
      });
    } catch {
      throw this.refreshRejected('Session expired or revoked');
    }

    return { access_token: this.accessToken(user, created.session.id), refresh_token: created.refreshToken };
  }

  /** The user, if they may still hold a session (not suspended or deactivated). */
  private async activeUser(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: ['id', 'tokenVersion', 'role', 'phone', 'status'],
    });
    if (!user || user.status === UserStatus.SUSPENDED || user.status === UserStatus.INACTIVE) return null;
    return user;
  }

  private accessToken(user: Pick<User, 'id' | 'role' | 'phone'>, sessionId: string): string {
    const payload: AuthUser = {
      id: user.id,
      sessionId,
      role: user.role,
      phone: user.phone,
      isAdmin: user.role === UserRole.CMS,
    };
    return this.jwtService.generateToken(payload);
  }

  private refreshRejected(message: string): NotAuthenticatedClientError {
    return new NotAuthenticatedClientError({
      context: 'AuthService.refreshToken',
      message,
      code: ErrorCodes.REFRESH_TOKEN_EXPIRED,
    });
  }

  async logout(userId: string, sessionId: string) {
    await this.sessionService.revoke(userId, sessionId, SessionRevokeReason.LOGOUT);
    this.monitor.info(`User ${userId} logged out`);
  }

  async logoutAllDevices(userId: string) {
    await this.userRepository.increment({ id: userId }, 'tokenVersion', 1); // also ends any legacy Redis session
    await this.sessionService.revokeAll(userId, SessionRevokeReason.LOGOUT_ALL);
  }

  /** The device list. Nothing secret: no token hashes. */
  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.sessionService.listActive(userId);
    return sessions.map((s) => ({
      id: s.id,
      platform: s.platform,
      deviceName: s.deviceName,
      appVersion: s.appVersion,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      current: s.id === currentSessionId,
    }));
  }

  /** Signs out one of the caller's own sessions (another device, or this one). */
  async revokeSession(userId: string, sessionId: string) {
    const revoked = await this.sessionService.revoke(userId, sessionId, SessionRevokeReason.REMOTE);
    if (!revoked) {
      // Someone else's session and a missing one look the same.
      throw new NotFoundClientError({
        context: 'AuthService.revokeSession',
        message: 'Session not found',
        code: ErrorCodes.SESSION_NOT_FOUND,
      });
    }
  }
}
