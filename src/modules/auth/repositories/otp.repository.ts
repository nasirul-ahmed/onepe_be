import { OTP } from '@modules/database/entities/otp.entity';
import { OtpType } from '@shared/enums/otp-type.enum';
import { DataSource } from 'typeorm';

export const OTPRepository = (dataSource: DataSource) =>
  dataSource.getRepository(OTP).extend({
    async findValidOTP(identifier: string, code: string, type: OtpType): Promise<OTP | null> {
      return this.createQueryBuilder('otp')
        .where('otp.identifier = :identifier', { identifier })
        .andWhere('otp.code = :code', { code })
        .andWhere('otp.type = :type', { type })
        .andWhere('otp.used = :used', { used: false })
        .andWhere('otp.expiresAt > :now', { now: new Date() })
        .getOne();
    },

    async invalidateAllOTPs(identifier: string, type: OtpType): Promise<void> {
      await this.createQueryBuilder()
        .update(OTP)
        .set({ used: true })
        .where('identifier = :identifier', { identifier })
        .andWhere('type = :type', { type })
        .andWhere('used = :used', { used: false })
        .execute();
    },
  });

export type OTPRepositoryType = ReturnType<typeof OTPRepository>;
export const OTP_REPOSITORY_PROVIDER = 'OTP_REPOSITORY';
export const OTP_Providers = [
  {
    provide: OTP_REPOSITORY_PROVIDER,
    useFactory: (dataSource: DataSource) => OTPRepository(dataSource),
    inject: [DataSource],
  },
];
