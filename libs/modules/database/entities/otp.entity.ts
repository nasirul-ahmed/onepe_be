import { OtpType } from '@shared/enums/otp-type.enum';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('otps')
export class OTP {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  identifier: string; // Can be email or phone number

  @Column()
  code: string;

  @Column({
    type: 'enum',
    enum: OtpType,
    default: OtpType.LOGIN,
  })
  type: OtpType;

  @Column()
  expiresAt: Date;

  @Column({ default: false })
  used: boolean;
  
  @Column({ nullable: true })
  attempts: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  isExpired(): boolean {
    return new Date() > this.expiresAt;
  }
}
