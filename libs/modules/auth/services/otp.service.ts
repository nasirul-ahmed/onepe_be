import { CacheService } from '@modules/cache/cache.service';
import { MonitoringService } from '@monitoring';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCodes } from '@shared/constants';
import { OtpType } from '@shared/enums/otp-type.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { ServerError } from '@shared/errors/server/server.error';
import { OTP_REPOSITORY_PROVIDER, OTPRepositoryType } from '../repositories/otp.repository';

const OTP_LENGTH = 6;

@Injectable()
export class OTPService {
  constructor(
    private monitor: MonitoringService,
    private cacheService: CacheService,
    private readonly configService: ConfigService,
    @Inject(OTP_REPOSITORY_PROVIDER) private readonly otpRepository: OTPRepositoryType,
  ) {}

  async generateOTP(identifier: string, type: OtpType, userId?: string): Promise<string> {
    // await this.checkRateLimit(identifier, type);

    const otp = this.generateNumericOtp();

    const expiresIn = this.getExpiryTime(type);
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    const environment = this.configService.get('env');

    this.monitor.info('Current environment', {
      context: OTPService.name,
      data: { environment },
    });

    const otpEntity = this.otpRepository.create({
      identifier,
      code: environment === 'production' ? otp : '123456',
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

    if (!otpRecord) {
      throw new ServerError({
        context: 'Invalid OTP',
        code: ErrorCodes.OTP_INVALID,
      });
    }

    if (otpRecord.isExpired()) {
      throw new ServerError({
        context: 'Invalid OTP',
        code: ErrorCodes.OTP_EXPIRED,
      });
    }

    otpRecord.attempts = (otpRecord.attempts || 0) + 1;

    if (otpRecord.attempts > 5) {
      otpRecord.used = true;
      await this.otpRepository.save(otpRecord);
      throw new ServerError({
        context: 'Too many OTP attempts. Please request a new OTP.',
        code: ErrorCodes.TOO_MANY_OTP_ATTEMPTS,
      });
    }

    // now verify code
    if (otpRecord.code !== code) {
      await this.otpRepository.save(otpRecord);
      throw new ServerError({
        context: 'Invalid OTP',
        code: ErrorCodes.OTP_INVALID,
      });
    }

    otpRecord.used = true;
    await this.otpRepository.save(otpRecord);

    this.monitor.info('Verified OTP', { context: OTPService.name, data: { identifier, type } });

    return true;
  }

  private generateNumericOtp(length: number = OTP_LENGTH): string {
    let otp = '';
    for (let i = 0; i < length; i++) {
      otp += Math.floor(Math.random() * 10).toString();
    }

    return otp;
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
