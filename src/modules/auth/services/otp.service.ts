import { AppConfigService } from '@configuration/app';
import { JWTConfigService } from '@configuration/jwt';
import { CacheService } from '@modules/cache/cache.service';
import { SmsSender } from '@modules/sms/sms-sender';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ErrorCode, ErrorCodes } from '@shared/constants';
import { OtpType } from '@shared/enums/otp-type.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { DEV_ONLY_ENVS, isDevOnlyEnv } from '@shared/helpers/environment';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { OTP_REPOSITORY_PROVIDER, OTPRepositoryType } from '../repositories/otp.repository';

const OTP_LENGTH = 6;

/** Stored instead of a random code when OTP_DEV_BYPASS=true (development/test only). Never sent anywhere. */
export const DEV_FIXED_OTP = '123456';

const MAX_VERIFY_ATTEMPTS = 5;
const MAX_CODES_PER_NUMBER_PER_DAY = 10;

@Injectable()
export class OTPService {
  constructor(
    private monitor: MonitoringService,
    private cacheService: CacheService,
    private readonly appConfig: AppConfigService,
    @Inject(OTP_REPOSITORY_PROVIDER) private readonly otpRepository: OTPRepositoryType,
    private readonly sms: SmsSender,
    private readonly jwtConfig: JWTConfigService,
  ) {
    // Boot-time refusal: a fixed, publicly known OTP would let anyone log in as any phone number.
    if (this.appConfig.otpDevBypass && !isDevOnlyEnv(this.appConfig.env)) {
      throw new Error(
        `OTP_DEV_BYPASS=true is not allowed when NODE_ENV=${this.appConfig.env || '(unset)'} — only ${DEV_ONLY_ENVS.join(' or ')}.`,
      );
    }
    if (!this.appConfig.otpDevBypass && !this.sms.isConfigured()) {
      // Not a refusal to boot: the back office and payment webhooks must keep working while SMS is being set up.
      this.monitor.error('SMS is not configured (TWILIO_*): nobody can sign in to the app', {
        context: OTPService.name,
      });
    }
  }

  /** Makes a login code, stores its hash and texts it to the number. Throws when it could not be sent. */
  async sendOTP(identifier: string, type: OtpType, userId?: string): Promise<void> {
    if (!this.appConfig.otpDevBypass) {
      if (!this.sms.isConfigured()) throw this.cannotSend();
      await this.assertMaySend(identifier);
    }

    const code = await this.generateOTP(identifier, type, userId);
    if (this.appConfig.otpDevBypass) return; // the fixed code is known; nothing to send

    try {
      await this.sms.send(identifier, `${code} is your OnePe login code. It is valid for 5 minutes. Never share it.`);
    } catch {
      throw this.cannotSend(); // already logged by the sender
    }
  }

  async generateOTP(identifier: string, type: OtpType, userId?: string): Promise<string> {
    // The fixed code only with the explicit dev flag (refused at boot outside development/test). It used to be
    // stored in every environment: the old check read a config key that does not exist.
    const otp = this.appConfig.otpDevBypass ? DEV_FIXED_OTP : this.generateNumericOtp();

    const expiresIn = this.getExpiryTime(type);
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    const otpEntity = this.otpRepository.create({
      identifier,
      code: this.hash(identifier, otp),
      type,
      expiresAt,
    });

    await this.otpRepository.save(otpEntity);

    this.monitor.info('Generated OTP', { context: OTPService.name, data: { type, userId } });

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

    // Client errors, never 401: the frontend treats any 401 as "refresh the access token".
    if (!otpRecord) {
      throw this.otpError('Invalid OTP', ErrorCodes.OTP_INVALID);
    }

    if (otpRecord.isExpired()) {
      throw this.otpError('OTP expired. Please request a new OTP.', ErrorCodes.OTP_EXPIRED);
    }

    // Counted in one statement before comparing, so guesses sent at the same moment can't share one attempt.
    const counted = await this.otpRepository
      .createQueryBuilder()
      .update()
      .set({ attempts: () => 'coalesce(attempts, 0) + 1' })
      .where('id = :id AND used = false AND coalesce(attempts, 0) < :max', {
        id: otpRecord.id,
        max: MAX_VERIFY_ATTEMPTS,
      })
      .execute();
    if (!counted.affected) {
      await this.otpRepository.update(otpRecord.id, { used: true });
      throw this.otpError(
        'Too many OTP attempts. Please request a new OTP.',
        ErrorCodes.TOO_MANY_OTP_ATTEMPTS,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!this.codesMatch(otpRecord.code, this.hash(identifier, code))) {
      throw this.otpError('Invalid OTP', ErrorCodes.OTP_INVALID);
    }

    // Conditional, so one code signs in once even when it is sent twice at the same moment.
    const spent = await this.otpRepository.update({ id: otpRecord.id, used: false }, { used: true });
    if (!spent.affected) throw this.otpError('Invalid OTP', ErrorCodes.OTP_INVALID);

    this.monitor.info('Verified OTP', { context: OTPService.name, data: { type } });

    return true;
  }

  /** Cryptographically random, zero-padded (Math.random is predictable). */
  private generateNumericOtp(length: number = OTP_LENGTH): string {
    return randomInt(0, 10 ** length)
      .toString()
      .padStart(length, '0');
  }

  /** Keyed, because a plain hash of six digits can be reversed by trying them all. */
  private hash(identifier: string, code: string): string {
    return createHmac('sha256', this.jwtConfig.secret).update(`otp:${identifier}:${code}`).digest('hex');
  }

  private codesMatch(expected: string, received: string): boolean {
    const a = Buffer.from(expected ?? '');
    const b = Buffer.from(received ?? '');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private otpError(message: string, code: ErrorCode, httpCode: number = HttpStatus.BAD_REQUEST): ClientError {
    return new ClientError({ context: OTPService.name, message, code, httpCode });
  }

  /**
   * Codes cost money and the login page is open to everyone. Two caps: per phone number and day, and for all numbers
   * together, so asking for codes with thousands of numbers can't run up the bill.
   */
  private async assertMaySend(identifier: string): Promise<void> {
    const sentToday = await this.otpRepository
      .createQueryBuilder('otp')
      .where('otp.identifier = :identifier', { identifier })
      .andWhere(`otp.createdAt > now() - interval '24 hours'`)
      .getCount();
    if (sentToday >= MAX_CODES_PER_NUMBER_PER_DAY) {
      throw this.otpError(
        'Too many codes were requested for this number today. Try again tomorrow.',
        ErrorCodes.TOO_MANY_OTP_ATTEMPTS,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const key = `sms:sent:${new Date().toISOString().slice(0, 10)}`;
    const count = await this.cacheService.redis.incr(key);
    if (count === 1) await this.cacheService.redis.expire(key, 2 * 24 * 60 * 60);
    if (count > this.appConfig.smsDailyLimit) {
      this.monitor.error('SMS_DAILY_LIMIT reached: no more login codes today', { context: OTPService.name });
      throw this.cannotSend();
    }
  }

  private cannotSend(): ClientError {
    return new ClientError({
      context: OTPService.name,
      code: ErrorCodes.SERVICE_UNAVAILABLE,
      httpCode: HttpStatus.SERVICE_UNAVAILABLE,
      public: { message: "We couldn't send your code right now. Try again in a few minutes." },
    });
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
