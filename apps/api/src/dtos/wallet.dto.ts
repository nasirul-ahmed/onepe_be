import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import { Expose } from 'class-transformer';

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
  amount?: number;
  currency?: Currency;
  paymentSessionId?: string;
}

export class WalletTopupResponseDto {
  @Expose()
  id: string;

  @Expose()
  referenceId: string;

  @Expose()
  amount: number;

  @Expose()
  currency: string;

  @Expose()
  status: PaymentStatus;

  @Expose()
  createdAt: Date;
}
