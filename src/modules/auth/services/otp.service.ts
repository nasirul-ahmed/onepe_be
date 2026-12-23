import { AppConfigService } from '@configuration/app';
import { CacheService } from '@modules/cache/cache.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ErrorCode, ErrorCodes } from '@shared/constants';
import { OtpType } from '@shared/enums/otp-type.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { DEV_ONLY_ENVS, isDevOnlyEnv } from '@shared/helpers/environment';
import { randomInt, timingSafeEqual } from 'crypto';
import { OTP_REPOSITORY_PROVIDER, OTPRepositoryType } from '../repositories/otp.repository';

const OTP_LENGTH = 6;

/** Stored instead of a random code when OTP_DEV_BYPASS=true (development/test only). Never sent anywhere. */
export const DEV_FIXED_OTP = '123456';

const MAX_VERIFY_ATTEMPTS = 5;

@Injectable()
export class OTPService {
  constructor(
    private monitor: MonitoringService,
    private cacheService: CacheService,
    private readonly appConfig: AppConfigService,
    @Inject(OTP_REPOSITORY_PROVIDER) private readonly otpRepository: OTPRepositoryType,
  ) {
    // Boot-time refusal: a fixed, publicly known OTP would let anyone log in as any phone number.
    if (this.appConfig.otpDevBypass && !isDevOnlyEnv(this.appConfig.env)) {
      throw new Error(
        `OTP_DEV_BYPASS=true is not allowed when NODE_ENV=${this.appConfig.env || '(unset)'} — only ${DEV_ONLY_ENVS.join(' or ')}.`,
      );
    }
  }

  async generateOTP(identifier: string, type: OtpType, userId?: string): Promise<string> {
    // await this.checkRateLimit(identifier, type);

    // The fixed code only with the explicit dev flag (refused at boot outside development/test). It used to be
    // stored in every environment: the old check read a config key that does not exist.
    const otp = this.appConfig.otpDevBypass ? DEV_FIXED_OTP : this.generateNumericOtp();

    const expiresIn = this.getExpiryTime(type);
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    const otpEntity = this.otpRepository.create({
      identifier,
      code: otp,
      type,
      expiresAt,
    });

    await this.otpRepository.save(otpEntity);

    await this.cacheService.setCache({
      key: `otp_rate:${identifier}:${type}`,
      data: Date.now(),
      expire: expiresIn,
    });

    this.monitor.info('Generated OTP', { context: OTPService.name, data: { identifier, type, userId } });

    return otp;
  }

  async verifyOTP(identifier: string, code: string, type: OtpType): Promise<boolean> {
    const otpRecord = await this.otpRepository.findOne({
      where: {
        identifier,
        type,
        used: false,
      },
      order: { createdAt: 'DESC' },
    });

    console.log('Verifying OTP:', { identifier, code, type, otpRecord });

    // Client errors, never 401: the frontend treats any 401 as "refresh the access token".
    if (!otpRecord) {
      throw this.otpError('Invalid OTP', ErrorCodes.OTP_INVALID);
    }

    if (otpRecord.isExpired()) {
      throw this.otpError('OTP expired. Please request a new OTP.', ErrorCodes.OTP_EXPIRED);
    }

    otpRecord.attempts = (otpRecord.attempts || 0) + 1;

    if (otpRecord.attempts > MAX_VERIFY_ATTEMPTS) {
      otpRecord.used = true;
      await this.otpRepository.save(otpRecord);
      throw this.otpError(
        'Too many OTP attempts. Please request a new OTP.',
        ErrorCodes.TOO_MANY_OTP_ATTEMPTS,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!this.codesMatch(otpRecord.code, code)) {
      await this.otpRepository.save(otpRecord);
      throw this.otpError('Invalid OTP', ErrorCodes.OTP_INVALID);
    }

    otpRecord.used = true;
    await this.otpRepository.save(otpRecord);

    this.monitor.info('Verified OTP', { context: OTPService.name, data: { identifier, type } });

    return true;
  }

  /** Cryptographically random, zero-padded (Math.random is predictable). */
  private generateNumericOtp(length: number = OTP_LENGTH): string {
    return randomInt(0, 10 ** length)
      .toString()
      .padStart(length, '0');
  }

  private codesMatch(expected: string, received: string): boolean {
    const a = Buffer.from(expected ?? '');
    const b = Buffer.from(received ?? '');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private otpError(message: string, code: ErrorCode, httpCode: number = HttpStatus.BAD_REQUEST): ClientError {
    return new ClientError({ context: OTPService.name, message, code, httpCode });
  }

  private async checkRateLimit(identifier: string, type: OtpType): Promise<void> {
    const lastOtp = await this.cacheService.getCache<number>(`otp_rate:${identifier}:${type}`);

    if (lastOtp) {
      const timeSinceLastOtp = Date.now() - lastOtp;
      if (timeSinceLastOtp < 60000) {
        // 1 minute
        throw new ClientError({
          context: 'Please wait before requesting another OTP',
          code: ErrorCodes.TOO_MANY_OTP_ATTEMPTS,
        });
      }
    }

    // Check daily limit
    const today = new Date().toISOString().split('T')[0];
    const dailyCount = await this.otpRepository.count({
      where: {
        identifier,
        type,
        createdAt: new Date(today),
      },
    });

    if (dailyCount >= 10) {
      throw new ClientError({
        context: 'Daily OTP limit exceeded',
        code: ErrorCodes.TOO_MANY_OTP_ATTEMPTS,
      });
    }
  }

  private getExpiryTime(type: OtpType): number {
    switch (type) {
      case OtpType.LOGIN:
        return 300; // 5 minutes
      case OtpType.PASSWORD_RESET:
        return 600; // 10 minutes
      default:
        return 300; // 5 minutes
    }
  }
}
