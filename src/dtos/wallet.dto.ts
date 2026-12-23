import { ApiProperty } from '@nestjs/swagger';
import { PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import { Expose, Type } from 'class-transformer';
import { IsNumber } from 'class-validator';

/** POST /wallet/topup-initiate. Amount is in RUPEES (max 2 decimals); range 1–50,000 is checked in the controller (INVALID_AMOUNT). */
export class InitiateTopupDto {
  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  amount: number;
}

export class ReserveDto {
  userId: string;
  amount: number;
  transactionId: string;
  description?: string;
}

export interface InitiateTopupResponseDto {
  topupId?: string;
  gateway?: string;
  key?: string;
  gatewayOrderId?: string;
  /** PAISE (e.g. ₹500 → 50000). Razorpay checkout takes this value as is. */
  amount?: number;
  currency?: Currency;
  paymentSessionId?: string;
}

export class WalletTopupResponseDto {
  @Expose()
  id: string;

  @Expose()
  referenceId: string;

  /** PAISE. */
  @Expose()
  amount: number;

  @Expose()
  currency: string;

  @Expose()
  status: PaymentStatus;

  @Expose()
  createdAt: Date;
}
