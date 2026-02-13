import { Inject, Injectable } from '@nestjs/common';
import { MonitoringService } from 'src/modules/monitoring';
import { MoreThan } from 'typeorm';
import { OTP } from '../../database/entities/otp.entity';
import { OTP_REPOSITORY_PROVIDER, OTPRepositoryType } from '../repositories/otp.repository';

@Injectable()
export class OTPService {
  constructor(
    private monitor: MonitoringService,
    @Inject(OTP_REPOSITORY_PROVIDER) private readonly otpRepository: OTPRepositoryType,
  ) {}

  generateOTP(length: number = 6): string {
    const digits = '0123456789';
    let otp = '';
    for (let i = 0; i < length; i++) {
      otp += digits[Math.floor(Math.random() * 10)];
    }
    return otp;
  }

  async createOTP(identifier: string, purpose: string, expiresInMinutes: number = 10): Promise<string> {
    // Invalidate any existing OTPs for this identifier and purpose
    await this.otpRepository.invalidateAllOTPs(identifier, purpose);

    // Generate new OTP
    const code = this.generateOTP();
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + expiresInMinutes);

    const otp = this.otpRepository.create({
      identifier,
      code,
      expiresAt,
      purpose,
    });

    this.monitor.info('OTP created', { data: otp });

    await this.otpRepository.save(otp);

    // TODO: In a real application, you would send this via SMS or email
    this.monitor.info('OTP generated for delivery', {
      data: { identifier, purpose, expiresAt: expiresAt.toISOString() },
    });

    return code;
  }

  async verifyOTP(identifier: string, code: string, purpose: string): Promise<boolean> {
    const otp = await this.otpRepository.findValidOTP(identifier, code, purpose);

    if (!otp) {
      return false;
    }

    // Mark OTP as used
    otp.used = true;
    await this.otpRepository.save(otp);

    return true;
  }

  async getValidOTP(identifier: string, purpose: string): Promise<OTP | null> {
    return this.otpRepository.findOne({
      where: {
        identifier,
        purpose,
        used: false,
        expiresAt: MoreThan(new Date()),
      },
    });
  }
}
